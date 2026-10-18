import { describe, expect, it } from 'vitest';
import {
  simulate,
  type OperationsTimeline,
  type TicketEvent,
  type StaffOverride,
} from '../src/lib/operations';

const at = (time: string) => Date.parse(`2026-10-15T${time}:00Z`);
const iso = (time: string) => new Date(at(time)).toISOString();
function model(): OperationsTimeline {
  return {
    orgId: 'org',
    timezone: 'UTC',
    dayStart: iso('00:00'),
    dayEnd: '2026-10-16T00:00:00Z',
    now: iso('23:59'),
    coverageStart: iso('08:00'),
    config: [
      {
        kind: 'queue',
        entity_id: 'q',
        effective_from: iso('08:00'),
        effective_to: null,
        data: {
          name: 'Queue',
          status: 'active',
          mode: 'booking',
          timezone: 'UTC',
          slot_duration: 10,
        },
      },
      ...['a', 'b'].map((id) => ({
        kind: 'assignment' as const,
        entity_id: id,
        effective_from: iso('08:00'),
        effective_to: null,
        data: { queueId: 'q', name: id },
      })),
      ...['one', 'two'].map((id) => ({
        kind: 'membership' as const,
        entity_id: id,
        effective_from: iso('08:00'),
        effective_to: null,
        data: { queueId: 'q', operator_id: id, status: 'active' },
      })),
    ],
    operators: [
      { id: 'one', name: 'One' },
      { id: 'two', name: 'Two' },
    ],
    eligibility: ['one', 'two'].map((id, i) => ({
      operator_id: id,
      assignment_id: i ? 'b' : 'a',
      effective_from: iso('08:00'),
      effective_to: null,
    })),
    shifts: ['one', 'two'].map((id) => ({
      id,
      operator_id: id,
      started_at: iso('08:00'),
      ended_at: iso('18:00'),
    })),
    availability: ['one', 'two'].map((id) => ({
      shift_id: id,
      started_at: iso('08:00'),
      ended_at: iso('18:00'),
    })),
    sessions: [],
    events: [],
  };
}
function ticket(id: string, assignment = 'a', created = '09:00', slot = '10:00'): TicketEvent {
  return {
    id: Number(id.replace(/\D/g, '')) || 1,
    ticket_id: id,
    queue_id: 'q',
    at: iso(created),
    status: 'waiting',
    assignment_id: assignment,
    ticket_number: id,
    slot_start: iso(slot),
    ticket_created_at: iso(created),
    service_start: null,
    completion_time: null,
    actor_id: null,
    reason: null,
    baseline: false,
  };
}
const run = (m: OperationsTimeline, changes: StaffOverride[] = [], end = '11:00') =>
  simulate(m, at('10:00'), at(end), changes, 'q', { recordedArrivals: true })!;

describe('staffing comparison trace', () => {
  it('shows reduced waiting even when both versions clear by End, with unique completions', () => {
    const m = model();
    m.events = Array.from({ length: 12 }, (_, i) => ticket(String(i)));
    const original = JSON.stringify(m);
    const baseline = run(m, [], '12:00');
    const changed = run(m, [{ operatorId: 'two', assignmentIds: ['a'], available: true }], '12:00');
    expect(baseline.comparison).toMatchObject({ waiting: 0, completed: 12, maxDelayMinutes: 110 });
    expect(changed.comparison).toMatchObject({ waiting: 0, completed: 12, maxDelayMinutes: 50 });
    expect(changed.comparison!.waitingTicketMinutes).toBeLessThan(
      baseline.comparison!.waitingTicketMinutes,
    );
    expect(JSON.stringify(m)).toBe(original);
  });
  it('applies help only at its exact From boundary and restores baseline staffing at Until', () => {
    const m = model();
    m.events = Array.from({ length: 12 }, (_, i) => ticket(String(i)));
    const a = run(m),
      b = run(m, [
        {
          operatorId: 'two',
          assignmentIds: ['a'],
          available: true,
          from: at('10:30'),
          to: at('10:50'),
        },
      ]);
    expect(b.comparison!.trace.filter((p) => p.at < at('10:30'))).toEqual(
      a.comparison!.trace.filter((p) => p.at < at('10:30')),
    );
    expect(a.comparison!.completed).toBe(6);
    expect(b.comparison!.completed).toBe(8);
    expect(b.comparison!.waiting).toBe(4);
  });
  it('introduces historical tickets at the later of recorded creation and booked time', () => {
    const m = model();
    m.events = [ticket('1', 'a', '10:15', '10:30'), ticket('2', 'a', '10:20', '11:00')];
    expect(run(m).comparison!.completed).toBe(1);
    expect(run(m).comparison!.trace.every((p) => p.at >= at('10:00'))).toBe(true);
    expect(
      run(m)
        .comparison!.trace.filter((p) => p.at < at('10:30'))
        .every((p) => p.waiting === 0),
    ).toBe(true);
    expect(simulate(m, at('10:00'), at('11:00'))!.comparison!.completed).toBe(0);
  });
  it('keeps cancellation separate from completion and retains simulated work before cancellation', () => {
    const m = model();
    const first = ticket('1'),
      second = ticket('2', 'a', '10:15', '10:30');
    m.events = [
      first,
      { ...first, id: 3, at: iso('10:05'), status: 'cancelled' },
      second,
      { ...second, id: 4, at: iso('10:20'), status: 'no_show' },
    ];
    const result = run(m);
    expect(result.comparison).toMatchObject({ completed: 0, cancelled: 1, noShow: 1, waiting: 0 });
    expect(result.assignments.find((a) => a.id === 'a')!.serviceMinutes).toBe(5);
  });
  it('shows harm in another queue while counting shared capacity only once', () => {
    const m = model();
    m.config.push({ ...m.config[0], entity_id: 'other' });
    m.config.find((c) => c.entity_id === 'b')!.data.queueId = 'other';
    m.eligibility = ['a', 'b'].map((assignment_id) => ({
      operator_id: 'one',
      assignment_id,
      effective_from: iso('08:00'),
      effective_to: null,
    }));
    m.availability = m.availability.filter((a) => a.shift_id === 'one');
    m.events = Array.from({ length: 12 }, (_, i) => ({
      ...ticket(String(i), i % 2 ? 'b' : 'a'),
      queue_id: i % 2 ? 'other' : 'q',
    }));
    const baseline = run(m),
      scenario = run(m, [{ operatorId: 'one', assignmentIds: ['a'], available: true }]);
    expect(baseline.capacityMinutes).toBe(60);
    expect(scenario.capacityMinutes).toBe(60);
    const before = baseline.comparison!.impacts.find((r) => r.queueId === 'other')!;
    const after = scenario.comparison!.impacts.find((r) => r.queueId === 'other')!;
    expect(after.waitingTicketMinutes).toBeGreaterThan(before.waitingTicketMinutes);
    expect(scenario.comparison!.completed).toBeGreaterThan(baseline.comparison!.completed);
  });
  it('uses the duration effective at each simulated service start', () => {
    const m = model();
    m.events = Array.from({ length: 8 }, (_, i) => ticket(String(i)));
    m.config[0].effective_to = iso('10:15');
    m.config.push({
      ...m.config[0],
      effective_from: iso('10:15'),
      effective_to: null,
      data: { ...m.config[0].data, slot_duration: 20 },
    });
    expect(run(m).comparison!.completed).toBe(4);
  });
  it('leaves a configuration gap unknown instead of using current settings', () => {
    const m = model();
    m.config[0].effective_to = iso('10:20');
    m.config.push({ ...m.config[0], effective_from: iso('10:30'), effective_to: null });
    expect(run(m)).toMatchObject({
      unknown: true,
      reason: 'history_unknown',
      backlogMinutes: null,
    });
  });
  it('does not fabricate arrivals from a first observation already completed', () => {
    const m = model();
    m.events = [{ ...ticket('1', 'a', '10:15'), status: 'completed' }];
    expect(run(m)).toMatchObject({ unknown: true, reason: 'demand_unknown' });
  });
  it('requires an explicit remaining-time assumption for an overrun and preserves the facts', () => {
    const m = model();
    m.events = [{ ...ticket('1'), status: 'in_progress', service_start: iso('09:40') }];
    m.sessions = [
      {
        id: 'service',
        ticket_id: '1',
        queue_id: 'q',
        assignment_id: 'a',
        operator_id: 'one',
        started_at: iso('09:40'),
        ended_at: null,
        outcome: null,
      },
    ];
    const before = JSON.stringify(m);
    expect(run(m)).toMatchObject({ unknown: true, reason: 'ongoing_unknown' });
    const assumed = simulate(m, at('10:00'), at('11:00'), [], 'q', {
      recordedArrivals: true,
      remainingServiceMinutes: 15,
    })!;
    expect(assumed.comparison).toMatchObject({ completed: 1, waiting: 0 });
    expect(assumed.assignments.find((a) => a.id === 'a')!.serviceMinutes).toBe(15);
    expect(JSON.stringify(m)).toBe(before);
  });
  it('supports a timed change to an assignment introduced after Start', () => {
    const m = model();
    m.config.find((c) => c.entity_id === 'b')!.effective_from = iso('10:30');
    m.eligibility = m.eligibility.filter((e) => e.operator_id !== 'two');
    m.events = Array.from({ length: 4 }, (_, i) => ticket(String(i), 'b', '10:30', '10:30'));
    const result = run(m, [
      {
        operatorId: 'two',
        assignmentIds: ['b'],
        available: true,
        from: at('10:30'),
        to: at('11:00'),
      },
    ]);
    expect(result.comparison!.completed).toBe(3);
    expect(result.comparison!.waiting).toBe(1);
  });
  it('isolates unrelated queues but retains connected queues sharing an operator', () => {
    const m = model();
    m.events = [ticket('1')];
    m.config.push({ ...m.config[0], entity_id: 'unrelated' });
    m.events.push({
      ...ticket('unknown'),
      queue_id: 'unrelated',
      status: 'in_progress',
      service_start: iso('09:00'),
    });
    expect(run(m).comparison!.completed).toBe(1);
    m.config.push({
      kind: 'membership',
      entity_id: 'shared',
      effective_from: iso('08:00'),
      effective_to: null,
      data: { operator_id: 'one', queueId: 'unrelated', status: 'active' },
    });
    expect(run(m)).toMatchObject({ unknown: true, reason: 'ongoing_unknown' });
  });
  it('never reclassifies fixed cancellations or expiration as successful completions', () => {
    const m = model();
    const cancelled = ticket('1'),
      expired = ticket('2');
    m.events = [
      cancelled,
      expired,
      { ...cancelled, at: iso('10:30'), status: 'cancelled' },
      { ...expired, at: iso('10:40'), status: 'cancelled', reason: 'expired' },
    ];
    expect(run(m).comparison).toMatchObject({
      completed: 0,
      cancelled: 1,
      expired: 1,
      noShow: 0,
      waiting: 0,
    });
  });
  it('lets actual service finish before hypothetical removal affects new work', () => {
    const m = model();
    m.events = [
      { ...ticket('1'), status: 'in_progress', service_start: iso('09:55') },
      ticket('2'),
    ];
    m.sessions = [
      {
        id: 'service',
        ticket_id: '1',
        queue_id: 'q',
        assignment_id: 'a',
        operator_id: 'one',
        started_at: iso('09:55'),
        ended_at: null,
        outcome: null,
      },
    ];
    const result = run(m, [{ operatorId: 'one', assignmentIds: [], available: false }]);
    expect(result.comparison).toMatchObject({ completed: 1, waiting: 1 });
    expect(result.assignments.find((a) => a.id === 'a')!.serviceMinutes).toBe(5);
  });
  it('does not invent zero capacity when a connected queue has a configuration gap', () => {
    const m = model();
    m.config.push({ ...m.config[0], entity_id: 'other', effective_to: iso('10:20') });
    m.config.push({ ...m.config[0], entity_id: 'other', effective_from: iso('10:30') });
    m.config.push({
      kind: 'membership',
      entity_id: 'shared',
      effective_from: iso('08:00'),
      effective_to: null,
      data: { operator_id: 'one', queueId: 'other', status: 'active' },
    });
    expect(run(m)).toMatchObject({ unknown: true, reason: 'history_unknown' });
  });
});
