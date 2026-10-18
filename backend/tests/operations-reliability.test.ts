import { describe, expect, it } from 'vitest';
import {
  whatIfFixtures,
  largeOperationsDefinition,
} from '../scripts/lib/operations-what-if-data.mjs';
import { simulate, summarize, type OperationsTimeline } from '../src/lib/operations';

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
        data: { status: 'active', slot_duration: 20, timezone: 'UTC' },
      },
      ...['a', 'b'].map((entity_id) => ({
        kind: 'assignment' as const,
        entity_id,
        effective_from: iso('08:00'),
        effective_to: null,
        data: { queueId: 'q' },
      })),
    ],
    operators: [{ id: 'one', name: 'One' }],
    eligibility: ['a', 'b'].map((assignment_id) => ({
      operator_id: 'one',
      assignment_id,
      effective_from: iso('08:00'),
      effective_to: null,
    })),
    shifts: [{ id: 's', operator_id: 'one', started_at: iso('08:00'), ended_at: iso('18:00') }],
    availability: [{ shift_id: 's', started_at: iso('08:00'), ended_at: iso('18:00') }],
    sessions: [],
    events: ['a', 'b', 'a'].map((assignment_id, i) => ({
      id: i,
      ticket_id: `t${i}`,
      ticket_number: `D00${i}`,
      queue_id: 'q',
      assignment_id,
      at: iso('09:00'),
      slot_start: iso(i === 0 ? '10:00' : i === 1 ? '10:05' : '10:06'),
      ticket_created_at: iso('09:00'),
      status: 'waiting',
      service_start: null,
      completion_time: null,
      actor_id: null,
      reason: null,
      baseline: false,
    })),
  };
}
export function renameOperators(m: OperationsTimeline, offset = 1) {
  const result = structuredClone(m),
    ids = m.operators.map((o) => o.id).sort();
  const renamed = new Map(
    ids.map((id, i) => [id, `operator-${String((i + offset) % ids.length).padStart(3, '0')}`]),
  );
  result.operators.reverse().forEach((o) => (o.id = renamed.get(o.id)!));
  result.eligibility.forEach((o) => (o.operator_id = renamed.get(o.operator_id)!));
  result.shifts.forEach((o) => (o.operator_id = renamed.get(o.operator_id)!));
  result.sessions.forEach((o) => {
    if (o.operator_id) o.operator_id = renamed.get(o.operator_id)!;
  });
  result.config.forEach((o) => {
    if (o.data.operator_id) o.data.operator_id = renamed.get(o.data.operator_id)!;
  });
  return result;
}
function conserved(result: NonNullable<ReturnType<typeof simulate>>) {
  const a = result.accounting!;
  expect(a.tickets).toBe(a.completed + a.waiting + a.inService + a.withdrawn + a.pendingOutcome);
  expect(a.operatorBusyMinutes).toBeLessThanOrEqual(result.capacityMinutes! + 1e-6);
}
describe('simulation reliability before expanding search', () => {
  it('interleaves equal-time categories instead of draining ticket prefixes in category order', () => {
    const m = model();
    m.config[0].data.slot_duration = 5;
    const template = m.events[0];
    m.events = ['a', 'a', 'a', 'b', 'b', 'b'].map((assignment_id, i) => ({
      ...template,
      id: i,
      ticket_id: `ticket-${i}`,
      ticket_number: `${assignment_id}${i}`,
      assignment_id,
      slot_start: iso('10:00'),
    }));
    const result = simulate(m, at('10:00'), at('10:10'), [], 'q', { recordedArrivals: true })!;
    expect(result.comparison!.impacts.map((r) => [r.assignmentId, r.completed])).toEqual([
      ['a', 1],
      ['b', 1],
    ]);
    expect(result.accounting).toMatchObject({
      completed: 2,
      serviceMinutes: 10,
      operatorBusyMinutes: 10,
    });
    const reversed = structuredClone(m);
    reversed.events.reverse();
    reversed.eligibility.reverse();
    expect(
      simulate(reversed, at('10:00'), at('10:10'), [], 'q', { recordedArrivals: true }),
    ).toEqual(result);
  });
  it('keeps earlier ready tickets ahead of later categories, while preserving recorded pauses in allocation-only scenarios', () => {
    const m = model();
    m.config[0].data.slot_duration = 5;
    m.events = m.events.slice(0, 2);
    m.availability = [
      { shift_id: 's', started_at: iso('08:00'), ended_at: iso('10:05') },
      { shift_id: 's', started_at: iso('10:20'), ended_at: iso('18:00') },
    ];
    const r = simulate(
      m,
      at('10:00'),
      at('10:25'),
      [{ operatorId: 'one', assignmentIds: ['a', 'b'] }],
      'q',
      { recordedArrivals: true },
    )!;
    expect(r.accounting).toMatchObject({ completed: 2, operatorBusyMinutes: 10 });
    expect(
      r
        .comparison!.trace.filter((p) => p.at >= at('10:05') && p.at < at('10:20'))
        .every((p) => p.assignments.b === 1),
    ).toBe(true);
    expect(r.capacityMinutes).toBe(10);
  });
  it('scopes recorded workload to historically related staff without inventing zeros', () => {
    const m = model();
    m.operators.push({ id: 'unrelated', name: 'Unrelated' });
    m.config.push({
      kind: 'membership',
      entity_id: 'foreign',
      effective_from: iso('08:00'),
      effective_to: null,
      data: { queueId: 'elsewhere', operator_id: 'unrelated', status: 'active' },
    });
    const stats = summarize(m, at('09:00'), at('11:00'), 'q')!;
    expect(stats.operators.map((o) => o.id)).toEqual(['one']);
    expect(stats.operators[0].averageMinutes).toBeNull();
  });
  it('finishes a simulated service before applying a timed allocation and never restarts it', () => {
    const m = model(),
      original = JSON.stringify(m);
    const result = simulate(
      m,
      at('10:00'),
      at('10:35'),
      [
        {
          operatorId: 'one',
          assignmentIds: ['b'],
          available: true,
          from: at('10:05'),
          to: at('10:25'),
        },
      ],
      'q',
      { recordedArrivals: true },
    )!;
    expect(result.unknown).toBe(false);
    expect(result.accounting).toMatchObject({
      starts: 2,
      completed: 1,
      inService: 1,
      waiting: 1,
      serviceMinutes: 35,
      operatorBusyMinutes: 35,
    });
    expect(result.assignments.find((a) => a.id === 'a')!.serviceMinutes).toBe(20);
    expect(result.assignments.find((a) => a.id === 'b')!.serviceMinutes).toBe(15);
    expect(
      result
        .comparison!.trace.filter((p) => p.at >= at('10:05') && p.at < at('10:20'))
        .every((p) => p.assignments.b === 1),
    ).toBe(true);
    conserved(result);
    expect(JSON.stringify(m)).toBe(original);
  });
  it('does not end work at a hypothetical pause, shift end or allocation expiry', () => {
    const m = model();
    m.shifts[0].ended_at = iso('10:10');
    m.availability[0].ended_at = iso('10:10');
    const r = simulate(
      m,
      at('10:00'),
      at('10:30'),
      [
        {
          operatorId: 'one',
          assignmentIds: [],
          available: false,
          from: at('10:05'),
          to: at('10:15'),
        },
      ],
      'q',
      { recordedArrivals: true },
    )!;
    expect(r.accounting).toMatchObject({
      completed: 1,
      starts: 1,
      serviceMinutes: 20,
      operatorBusyMinutes: 20,
    });
    conserved(r);
  });
  it('counts a multi-participant service once and each participant capacity once', () => {
    const m = model();
    m.operators.push({ id: 'two', name: 'Two' });
    m.eligibility.push({
      operator_id: 'two',
      assignment_id: 'b',
      effective_from: iso('08:00'),
      effective_to: null,
    });
    m.shifts.push({ ...m.shifts[0], id: 's2', operator_id: 'two' });
    m.availability.push({ ...m.availability[0], shift_id: 's2' });
    m.events[0] = { ...m.events[0], status: 'in_progress', service_start: iso('09:55') };
    m.sessions = ['one', 'two'].map((operator_id) => ({
      id: operator_id,
      ticket_id: 't0',
      queue_id: 'q',
      assignment_id: 'a',
      operator_id,
      started_at: iso('09:55'),
      ended_at: null,
      outcome: null,
    }));
    m.eligibility.push({
      operator_id: 'two',
      assignment_id: 'a',
      effective_from: iso('08:00'),
      effective_to: null,
    });
    const r = simulate(m, at('10:00'), at('10:30'), [], 'q', { recordedArrivals: true })!;
    expect(r.accounting).toMatchObject({
      serviceMinutes: 45,
      operatorBusyMinutes: 60,
      completed: 1,
      inService: 2,
    });
    conserved(r);
  });
  it('keeps cancellation workload and pending recorded outcomes conserved', () => {
    const m = model();
    m.events = m.events.slice(0, 1);
    m.events.push({ ...m.events[0], id: 10, at: iso('10:25'), status: 'cancelled' });
    const r = simulate(m, at('10:00'), at('10:30'), [], 'q', { recordedArrivals: true })!;
    expect(r.accounting).toMatchObject({
      completed: 0,
      withdrawn: 1,
      serviceMinutes: 20,
      starts: 1,
    });
    conserved(r);
  });
  it('is invariant to staff IDs and input order in the actual 10-by-10 staffing topology', () => {
    const row = whatIfFixtures('2026-10-15', undefined, [largeOperationsDefinition])[0];
    const m = row.model as OperationsTimeline,
      from = Date.parse('2026-10-15T11:00:00+04:00'),
      to = from + 3600000;
    const baseline = simulate(m, from, to, [], row.id, { recordedArrivals: true })!;
    expect(baseline.unknown).toBe(false);
    conserved(baseline);
    for (let i = 1; i <= 10; i++)
      expect(
        simulate(renameOperators(m, i), from, to, [], row.id, { recordedArrivals: true }),
      ).toEqual(baseline);
  });
});
