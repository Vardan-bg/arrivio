import { describe, expect, it } from 'vitest';
import {
  assignmentColor,
  effectiveTicketState,
  ms,
  snapshot,
  summarize,
  simulate,
  unionMinutes,
  waitingDemand,
  type OperationsTimeline,
  type TicketEvent,
  type Session,
} from '../src/lib/operations';
const t = (clock: string) => `2026-10-14T${clock}:00.000Z`;
const event = (
  id: number,
  ticket_id: string,
  at: string,
  status: string,
  assignment_id = 'a',
): TicketEvent => ({
  id,
  ticket_id,
  queue_id: 'q',
  at: t(at),
  status,
  assignment_id,
  ticket_number: null,
  slot_start: null,
  ticket_created_at: t('08:00'),
  service_start: status === 'waiting' ? null : t('09:00'),
  completion_time: status === 'completed' ? t(at) : null,
  actor_id: null,
  reason: null,
  baseline: false,
});
const session = (
  id: string,
  ticket_id: string,
  operator_id: string | null,
  start: string,
  end: string,
  assignment_id = 'a',
  outcome = 'completed',
): Session => ({
  id,
  ticket_id,
  queue_id: 'q',
  operator_id,
  assignment_id,
  started_at: t(start),
  ended_at: t(end),
  outcome,
});
function model(): OperationsTimeline {
  return {
    orgId: 'org',
    timezone: 'UTC',
    dayStart: t('00:00'),
    dayEnd: '2026-10-15T00:00:00Z',
    now: t('17:00'),
    coverageStart: t('08:00'),
    config: [
      {
        entity_id: 'q',
        kind: 'queue',
        effective_from: t('08:00'),
        effective_to: null,
        data: { status: 'active', slot_duration: 10 },
      },
      {
        entity_id: 'a',
        kind: 'assignment',
        effective_from: t('08:00'),
        effective_to: t('13:00'),
        data: { name: 'Banking', queueId: 'q' },
      },
      {
        entity_id: 'a',
        kind: 'assignment',
        effective_from: t('13:00'),
        effective_to: null,
        data: { name: 'New name', queueId: 'q' },
      },
      {
        entity_id: 'b',
        kind: 'assignment',
        effective_from: t('09:30'),
        effective_to: t('15:00'),
        data: { name: 'Insurance', queueId: 'q' },
      },
    ],
    eligibility: [
      {
        operator_id: 'op',
        assignment_id: 'a',
        effective_from: t('08:00'),
        effective_to: t('11:00'),
      },
      { operator_id: 'op', assignment_id: 'b', effective_from: t('09:30'), effective_to: null },
    ],
    shifts: [
      { id: 'shift', operator_id: 'op', started_at: '2026-10-13T23:00:00Z', ended_at: t('16:00') },
    ],
    availability: [
      { shift_id: 'shift', started_at: '2026-10-13T23:00:00Z', ended_at: t('12:00') },
      { shift_id: 'shift', started_at: t('12:30'), ended_at: t('16:00') },
    ],
    operators: [{ id: 'op', name: 'Operator' }],
    events: [
      event(1, 'one', '08:30', 'waiting'),
      { ...event(2, 'one', '09:50', 'in_progress'), service_start: t('09:50') },
      { ...event(3, 'one', '10:20', 'completed'), service_start: t('09:50') },
      event(4, 'two', '09:45', 'waiting'),
      { ...event(5, 'two', '09:55', 'in_progress'), service_start: t('09:55') },
      { ...event(6, 'two', '10:05', 'cancelled'), service_start: t('09:55') },
    ],
    sessions: [
      session('s1', 'one', 'op', '09:50', '10:20'),
      session('s2', 'one', 'other', '09:50', '10:20'),
      session('s3', 'two', null, '09:55', '10:05', 'a', 'cancelled'),
    ],
  };
}

it.each(['completed', 'cancelled', 'no_show'])(
  'does not present a terminal %s ticket as still served when a session end is missing',
  (outcome) => {
    const m = model();
    m.events = [
      event(1, 'one', '08:30', 'waiting'),
      event(2, 'one', '09:00', 'in_progress'),
      event(3, 'one', '09:30', outcome),
    ];
    m.sessions = [
      { ...session('legacy-open', 'one', 'op', '09:00', '09:30'), ended_at: null, outcome: null },
    ];
    const original = JSON.stringify(m);
    expect(snapshot(m, ms(t('09:15')))!.operators[0].serving).toHaveLength(1);
    const after = snapshot(m, ms(t('09:30')))!.operators[0];
    expect(after.serving).toHaveLength(0);
    expect(after.unresolvedServices).toHaveLength(1);
    expect(simulate(m, ms(t('09:45')), ms(t('10:00')))!.reason).toBe('ongoing_unknown');
    expect(JSON.stringify(m)).toBe(original);
  },
);
describe('shared Operations Room model', () => {
  it('keeps pre-closing busy minutes while marking missing post-closing work unknown', () => {
    const m = model();
    m.now = t('17:10');
    m.config[0].data.working_hours = { wed: { start: '09:00', end: '17:00' } };
    m.shifts[0].ended_at = null;
    m.availability = [{ shift_id: 'shift', started_at: t('08:00'), ended_at: null }];
    m.events = [
      event(1, 'late', '16:00', 'waiting'),
      { ...event(2, 'late', '16:50', 'in_progress'), service_start: t('16:50') },
    ];
    m.sessions = [
      { ...session('late', 'late', 'op', '16:50', '17:00'), ended_at: null, outcome: null },
    ];
    const before = JSON.stringify(m);
    expect(snapshot(m, ms(t('17:00')))!.tickets[0]).toMatchObject({
      status: 'closed',
      recorded_status: 'in_progress',
      service_end_unknown: true,
    });
    expect(summarize(m, ms(t('16:45')), ms(t('17:00')))!).toMatchObject({
      serviceMinutes: 10,
      serviceMinutesIncomplete: false,
    });
    const stats = summarize(m, ms(t('16:45')), ms(t('17:10')))!;
    expect(stats).toMatchObject({
      completed: 0,
      cancelled: 0,
      serviceMinutes: 10,
      serviceMinutesIncomplete: true,
    });
    expect(stats.operators[0]).toMatchObject({
      busyMinutes: 10,
      busyMinutesIncomplete: true,
      busyShare: null,
    });
    expect(summarize(m, ms(t('17:01')), ms(t('17:10')))!).toMatchObject({
      serviceMinutes: null,
      serviceMinutesIncomplete: true,
    });
    expect(JSON.stringify(m)).toBe(before);
  });
  it('derives unserved day closure at queue-local midnight while preserving recorded outcomes and ongoing work', () => {
    const stale = {
      ...event(1, 'old', '00:00', 'waiting'),
      ticket_created_at: '2026-10-13T23:50:00Z',
    };
    const before = JSON.stringify(stale);
    expect(effectiveTicketState(stale, ms('2026-10-13T23:59:59Z'), 'UTC').status).toBe('waiting');
    expect(effectiveTicketState(stale, ms(t('00:00')), 'UTC')).toMatchObject({
      status: 'closed',
      recorded_status: 'waiting',
      derived_closed: true,
    });
    for (const status of ['completed', 'cancelled', 'no_show']) {
      expect(effectiveTicketState({ ...stale, status }, ms(t('10:00')), 'UTC')).toMatchObject({
        status,
        derived_closed: false,
      });
    }
    expect(
      effectiveTicketState(
        { ...stale, status: 'in_progress', service_start: stale.ticket_created_at },
        ms(t('10:00')),
        'UTC',
      ),
    ).toMatchObject({ status: 'closed', derived_closed: true, service_end_unknown: true });
    expect(
      effectiveTicketState({ ...stale, slot_start: t('11:00') }, ms(t('10:00')), 'UTC').status,
    ).toBe('waiting');
    expect(
      effectiveTicketState({ ...stale, ticket_created_at: undefined }, ms(t('10:00')), 'UTC')
        .day_unknown,
    ).toBe(true);
    expect(JSON.stringify(stale)).toBe(before);
    // Spring and autumn days are 23 and 25 hours; do not add a fixed 24 hours.
    for (const [start, end] of [
      ['2026-03-08T05:00:00Z', '2026-03-09T04:00:00Z'],
      ['2026-11-01T04:00:00Z', '2026-11-02T05:00:00Z'],
    ]) {
      const ticket = { ...stale, ticket_created_at: start };
      expect(effectiveTicketState(ticket, ms(end) - 1, 'America/New_York').status).toBe('waiting');
      expect(effectiveTicketState(ticket, ms(end), 'America/New_York').status).toBe('closed');
    }
  });
  it('separates due tickets, later-today bookings and future-day bookings without inventing physical attendance', () => {
    const m = model();
    m.sessions = [];
    m.events = [
      { ...event(1, 'due', '09:00', 'waiting'), slot_start: t('09:30'), slot_end: t('09:45') },
      { ...event(2, 'later', '09:00', 'waiting'), slot_start: t('10:30') },
      { ...event(3, 'tomorrow', '09:00', 'waiting'), slot_start: '2026-10-15T09:00:00Z' },
      { ...event(4, 'unscheduled', '09:00', 'waiting'), slot_start: null },
    ];
    const current = snapshot(m, ms(t('10:00')))!;
    expect(current.demand.due.map((e) => e.ticket_id)).toEqual(['due', 'unscheduled']);
    expect(current.demand.pastScheduled.map((e) => e.ticket_id)).toEqual(['due']);
    expect(current.demand.laterToday.map((e) => e.ticket_id)).toEqual(['later']);
    expect(current.demand.otherDay.map((e) => e.ticket_id)).toEqual(['tomorrow']);
    expect(snapshot(m, ms(t('10:30')))!.demand.due).toHaveLength(3);
    expect(snapshot(m, ms(t('09:00')))!.demand.laterToday).toHaveLength(2);
    expect(simulate(m, ms(t('10:00')), ms(t('11:00')))!.backlogMinutes).toBe(0); // tomorrow is not simulated today
  });
  it('marks passed booked intervals without inventing attendance or terminal outcomes', () => {
    const rows = [
      { ...event(1, 'waiting', '09:00', 'waiting'), slot_start: t('09:30'), slot_end: t('09:45') },
      { ...event(2, 'called', '09:00', 'called'), slot_start: t('09:30'), slot_end: t('10:00') },
      { ...event(3, 'early-call', '09:00', 'called'), slot_start: t('10:30') },
      { ...event(4, 'at-start', '09:00', 'waiting'), slot_start: t('10:00') },
      { ...event(5, 'serving', '09:00', 'in_progress'), slot_start: t('09:30') },
      { ...event(6, 'closed', '09:00', 'closed'), slot_start: t('09:30') },
      { ...event(7, 'unscheduled', '09:00', 'waiting'), slot_start: null },
      {
        ...event(8, 'within-slot', '09:00', 'waiting'),
        slot_start: t('09:55'),
        slot_end: t('10:10'),
      },
      { ...event(9, 'missing-end', '09:00', 'waiting'), slot_start: t('09:00') },
    ];
    const original = JSON.stringify(rows);
    expect(
      waitingDemand(rows, ms(t('10:00')), ms(t('23:59'))).pastScheduled.map(
        (ticket) => ticket.ticket_id,
      ),
    ).toEqual(['waiting', 'called']);
    expect(JSON.stringify(rows)).toBe(original);
  });
  it('reports completed processing averages per assignment, operator and operator-assignment with sample coverage', () => {
    const m = model();
    m.operators.push({ id: 'other', name: 'Other' });
    m.events.push(
      event(7, 'next', '11:00', 'waiting', 'b'),
      { ...event(8, 'next', '11:00', 'in_progress', 'b'), service_start: t('11:00') },
      { ...event(9, 'next', '11:20', 'completed', 'b'), service_start: t('11:00') },
    );
    m.sessions.push(
      session('s4', 'next', 'op', '11:00', '11:10', 'b', 'redirected'),
      session('s5', 'next', 'other', '11:00', '11:20', 'b'),
      session('duplicate', 'one', 'op', '09:55', '10:00', 'a', 'redirected'),
    );
    const result = summarize(m, ms(t('10:00')), ms(t('12:00')))!;
    expect(result.assignments.find((a) => a.id === 'a')).toMatchObject({
      averageMinutes: 30,
      medianMinutes: 30,
      durationSamples: 1,
    });
    expect(result.assignments.find((a) => a.id === 'b')).toMatchObject({
      averageMinutes: 20,
      medianMinutes: 20,
      durationSamples: 1,
    });
    expect(result.operators[0]).toMatchObject({
      averageMinutes: 20,
      medianMinutes: 20,
      durationSamples: 2,
      completedParticipations: 2,
    });
    expect(result.operators[1]).toMatchObject({
      averageMinutes: 25,
      medianMinutes: 25,
      durationSamples: 2,
    });
    expect(result.operators[0].assignments.find((a) => a.id === 'b')).toMatchObject({
      averageMinutes: 10,
      medianMinutes: 10,
      durationSamples: 1,
    });
    // Unknown full-request coverage excludes its duration, not its authoritative completion.
    m.sessions.find((s) => s.id === 's4')!.start_known = false;
    const partial = summarize(m, ms(t('10:00')), ms(t('12:00')))!;
    expect(partial.completed).toBe(2);
    expect(partial.operators[0]).toMatchObject({
      averageMinutes: 30,
      durationSamples: 1,
      completedParticipations: 2,
    });
    expect(partial.assignments.find((a) => a.id === 'b')).toMatchObject({
      averageMinutes: null,
      medianMinutes: null,
      durationSamples: 0,
    });
  });
  it('counts actual completed participation, including earlier handovers, without duplicating tickets', () => {
    const m = model();
    m.operators.push({ id: 'other', name: 'Other' });
    // A participant can leave before completion; duplicate segments still count once.
    m.sessions[0].ended_at = t('10:00');
    m.sessions[0].outcome = 'redirected';
    m.sessions.push(session('repeat', 'one', 'op', '09:50', '09:55', 'a', 'redirected'));
    // Session labels alone must not invent a completed ticket absent from the ledger.
    m.sessions.push(session('ghost', 'ghost', 'op', '10:01', '10:02'));
    const result = summarize(m, ms(t('10:10')), ms(t('10:30')))!;
    expect(result.completed).toBe(1);
    expect(result.operators.map((o) => o.completedParticipations)).toEqual([1, 1]);
    expect(result.operators[0].busyMinutes).toBe(0); // work occurred before the selected bucket
    expect(result.operators[1].busyMinutes).toBe(10);
  });
  it('compares unioned organization work with shift availability, excluding pauses and showing queue share', () => {
    const m = model();
    m.sessions = [
      session('a', 'x', 'op', '11:30', '12:00'),
      { ...session('b', 'y', 'op', '12:30', '13:00'), queue_id: 'other' },
    ];
    const op = summarize(m, ms(t('11:00')), ms(t('13:00')), 'q')!.operators[0];
    expect(op).toMatchObject({
      busyMinutes: 30,
      availableMinutes: 90,
      totalBusyMinutes: 60,
      otherQueueMinutes: 30,
      busyShare: 2 / 3,
    });
    m.availability = [];
    expect(summarize(m, ms(t('11:00')), ms(t('13:00')))!.operators[0].busyShare).toBeNull();
    m.availability = [{ shift_id: 'shift', started_at: t('11:00'), ended_at: t('11:45') }];
    // Work outside reliable available time is not capped into a misleading 100% bar.
    expect(summarize(m, ms(t('11:00')), ms(t('13:00')))!.operators[0].busyShare).toBeNull();
    m.sessions = [];
    expect(summarize(m, ms(t('11:00')), ms(t('13:00')))!.operators[0]).toMatchObject({
      busyMinutes: null,
      completedParticipations: null,
      busyShare: null,
    });
  });
  it('adds hypothetical assignments only within historical queue membership, then restores actual allocation', () => {
    const m = model();
    m.events = [event(1, 'x', '10:00', 'waiting', 'b')];
    m.sessions = [];
    m.eligibility = [m.eligibility[0]]; // actual allocation is only a
    m.config.push({
      entity_id: 'member',
      kind: 'membership',
      effective_from: t('09:00'),
      effective_to: t('11:00'),
      data: { operator_id: 'op', queueId: 'q', status: 'active' },
    });
    const before = JSON.stringify(m);
    expect(snapshot(m, ms(t('10:00')))!.operators[0].assignableAssignments).toEqual(['a', 'b']);
    expect(simulate(m, ms(t('10:00')), ms(t('10:30')))!.backlogMinutes).toBe(10);
    const result = simulate(m, ms(t('10:00')), ms(t('10:30')), [
      {
        operatorId: 'op',
        assignmentIds: ['a', 'b'],
        available: true,
        from: ms(t('10:15')),
        to: ms(t('10:30')),
      },
    ])!;
    expect(result.backlogMinutes).toBe(0);
    expect(result.capacityMinutes).toBe(30); // adding a direction never creates a second worker
    expect(
      simulate(m, ms(t('10:00')), ms(t('10:30')), [
        {
          operatorId: 'op',
          assignmentIds: ['a', 'b'],
          available: true,
          from: ms(t('10:15')),
          to: ms(t('10:20')),
        },
      ])!.backlogMinutes,
    ).toBe(0); // the current service finishes; actual allocation resumes for the next ticket
    expect(JSON.stringify(m)).toBe(before);
    expect(snapshot(m, ms(t('11:00')))!.operators[0].assignableAssignments).toEqual([]);
    m.config.push({
      entity_id: 'foreign',
      kind: 'assignment',
      effective_from: t('08:00'),
      effective_to: null,
      data: { queueId: 'other' },
    });
    // A malformed override is reported as an unknown scenario, never thrown:
    // the what-if view calls simulate during render.
    expect(
      simulate(m, ms(t('10:00')), ms(t('10:30')), [
        {
          operatorId: 'op',
          assignmentIds: ['foreign'],
          available: true,
        },
      ]),
    ).toMatchObject({ unknown: true, reason: 'ineligible_operator' });
  });
  it('never projects modern configuration before coverage', () => {
    expect(snapshot(model(), ms(t('07:59')))).toBeNull();
    expect(summarize(model(), ms(t('07:59')), ms(t('09:00')))).toBeNull();
  });
  it('reconstructs added/removed/renamed assignments and staff moves at exact boundaries', () => {
    const m = model();
    expect(snapshot(m, ms(t('09:00')))!.assignments.map((a) => a.entity_id)).toEqual(['a']);
    expect(snapshot(m, ms(t('10:00')))!.operators[0].assignments).toEqual(['a', 'b']);
    expect(snapshot(m, ms(t('11:00')))!.operators[0].assignments).toEqual(['b']);
    expect(snapshot(m, ms(t('12:59')))!.assignments[0].data.name).toBe('Banking');
    expect(snapshot(m, ms(t('13:00')))!.assignments[0].data.name).toBe('New name');
    expect(snapshot(m, ms(t('15:00')))!.assignments.map((a) => a.entity_id)).toEqual(['a']);
  });
  it('separates eligibility, on-shift, availability and service including carried shifts', () => {
    const m = model();
    expect(snapshot(m, ms(t('10:00')))!.operators[0]).toMatchObject({
      onShift: true,
      available: true,
    });
    expect(snapshot(m, ms(t('10:00')))!.operators[0].serving).toHaveLength(1);
    expect(snapshot(m, ms(t('12:00')))!.operators[0]).toMatchObject({
      onShift: true,
      available: false,
    });
    expect(snapshot(m, ms(t('16:00')))!.operators[0]).toMatchObject({
      onShift: false,
      available: false,
      assignments: ['b'],
    });
  });
  it('conserves elapsed service across buckets, including cancellation and multiple participants', () => {
    const m = model();
    const a = summarize(m, ms(t('09:00')), ms(t('10:00')))!;
    const b = summarize(m, ms(t('10:00')), ms(t('11:00')))!;
    const whole = summarize(m, ms(t('09:00')), ms(t('11:00')))!;
    expect(a.serviceMinutes).toBe(15);
    expect(b.serviceMinutes).toBe(25);
    expect(whole.serviceMinutes).toBe(40);
    expect(a.serviceMinutes! + b.serviceMinutes!).toBe(whole.serviceMinutes);
    expect(whole.completed).toBe(1);
    expect(whole.cancelled).toBe(1);
    expect(whole.duringService).toBe(1);
    expect(whole.cancellationRate).toBe(0.5);
    expect(whole.operators[0].busyMinutes).toBe(30);
    expect(whole.unAttributedMinutes).toBe(10);
    expect(whole.averageMinutes).toBe(20);
    expect(whole.medianMinutes).toBe(20);
  });
  it('unions overlapping employee intervals rather than duplicating minutes', () => {
    expect(
      unionMinutes(
        [session('a', 'x', 'op', '09:00', '09:30'), session('b', 'y', 'op', '09:15', '09:45')],
        ms(t('09:00')),
        ms(t('10:00')),
      ),
    ).toBe(45);
  });
  it('counts transitions at a bucket start once and preserves complete durations across buckets', () => {
    const m = model();
    const before = summarize(m, ms(t('09:00')), ms(t('10:20')))!;
    const after = summarize(m, ms(t('10:20')), ms(t('11:00')))!;
    expect(before.completed).toBe(0);
    expect(after.completed).toBe(1);
    expect(after.averageMinutes).toBe(30);
    expect(summarize(m, ms(t('09:00')), ms(t('11:00')))!.completed).toBe(
      before.completed + after.completed,
    );
  });
  it('keeps a duration unknown when earlier redirect segments are missing from the day payload', () => {
    const m = model();
    m.sessions = m.sessions
      .filter((s) => s.ticket_id === 'one')
      .map((s) => ({ ...s, started_at: t('10:10') }));
    expect(summarize(m, ms(t('10:00')), ms(t('11:00')))!.averageMinutes).toBeNull();
    expect(summarize(m, NaN, ms(t('11:00')))).toBeNull();
  });
  it('excludes migration-time partial sessions from full duration averages', () => {
    const m = model();
    m.sessions.forEach((s) => {
      s.start_known = false;
    });
    const stats = summarize(m, ms(t('09:00')), ms(t('11:00')))!;
    expect(stats.serviceMinutes).toBe(40);
    expect(stats.averageMinutes).toBeNull();
    expect(stats.medianMinutes).toBeNull();
  });
  it('distinguishes cancellation, expiration and no-show; missing duration stays unknown', () => {
    const m = model();
    m.sessions = [];
    m.events.push(
      { ...event(7, 'three', '10:30', 'cancelled'), reason: 'expired' },
      event(8, 'four', '10:40', 'no_show'),
    );
    const result = summarize(m, ms(t('09:00')), ms(t('11:00')))!;
    expect(result).toMatchObject({
      completed: 1,
      cancelled: 1,
      expired: 1,
      noShow: 1,
      serviceMinutes: null,
      averageMinutes: null,
    });
    expect(result.operators[0].busyMinutes).toBeNull();
  });
  it('uses one resource for shared assignments and never mutates the model', () => {
    const m = model();
    m.events = [event(1, 'x', '09:30', 'waiting'), event(2, 'y', '09:30', 'waiting', 'b')];
    m.sessions = [];
    const before = JSON.stringify(m);
    const actual = simulate(m, ms(t('10:00')), ms(t('11:00')))!;
    expect(actual.capacityMinutes).toBe(60);
    expect(actual.backlogMinutes).toBe(0);
    expect(actual.assignments.reduce((n, a) => n + a.serviceMinutes, 0)).toBe(20);
    const paused = simulate(m, ms(t('10:00')), ms(t('11:00')), [
      { operatorId: 'op', assignmentIds: ['a', 'b'], available: false },
    ])!;
    expect(paused.capacityMinutes).toBe(0);
    expect(paused.backlogMinutes).toBe(20);
    expect(JSON.stringify(m)).toBe(before);
    expect(
      simulate(m, ms(t('10:00')), ms(t('11:00')), [
        { operatorId: 'op', assignmentIds: ['foreign'], available: true },
      ]),
    ).toMatchObject({ unknown: true, reason: 'ineligible_operator' });
  });
  it('does not fabricate duration assumptions and uses stable assignment colours', () => {
    const m = model();
    m.config[0].data.slot_duration = null;
    expect(simulate(m, ms(t('10:00')), ms(t('11:00')))!.backlogMinutes).toBeNull();
    expect(assignmentColor('a')).toBe(assignmentColor('a'));
  });
  it('uses actual leaf assignments, not their grouping parents', () => {
    const m = model();
    m.config.push({
      entity_id: 'group',
      kind: 'assignment',
      effective_from: t('08:00'),
      effective_to: null,
      data: { name: 'Group', queueId: 'q' },
    });
    m.config.find((c) => c.entity_id === 'a')!.data.parent_id = 'group';
    m.events = [event(1, 'leaf', '09:30', 'waiting')];
    m.sessions = [];
    expect(simulate(m, ms(t('10:00')), ms(t('10:15')))!.backlogMinutes).toBe(0);
  });
  it('keeps missing ongoing duration explicit and handles large demand without minute-by-ticket scans', () => {
    const m = model();
    expect(simulate(m, ms(t('10:00')), ms(t('11:00')))!.reason).toBe('ongoing_unknown');
    m.events = Array.from({ length: 20000 }, (_, i) => event(i, 'ticket-' + i, '09:30', 'waiting'));
    m.sessions = [];
    expect(simulate(m, ms(t('10:00')), ms(t('17:00')))!).toMatchObject({
      unknown: false,
      backlogMinutes: 199940,
      capacityMinutes: 270,
    });
  });
  it('applies recorded operator moves at exact interval boundaries', () => {
    const m = model();
    m.sessions = [];
    m.events = ['a1', 'a2', 'a3', 'a4'].map((id, i) => event(i, id, '09:30', 'waiting'));
    m.events.push(event(10, 'b1', '09:30', 'waiting', 'b'));
    const result = simulate(m, ms(t('10:30')), ms(t('11:30')))!;
    // Equal-time a/b tickets are mixed before the 11:00 move; b is no longer
    // postponed solely because its category sorts after all the a ticket numbers.
    expect(result).toMatchObject({ unknown: false, capacityMinutes: 60, backlogMinutes: 20 });
    expect(result.assignments.find((a) => a.id === 'a')!.serviceMinutes).toBe(20);
    expect(result.assignments.find((a) => a.id === 'b')!.serviceMinutes).toBe(10);
  });
  it('uses service-start configuration when planned duration changes mid-interval', () => {
    const m = model();
    m.sessions = [];
    m.eligibility = [
      { operator_id: 'op', assignment_id: 'a', effective_from: t('08:00'), effective_to: null },
    ];
    m.config[0].effective_to = t('10:30');
    m.config.push({
      ...m.config[0],
      effective_from: t('10:30'),
      effective_to: null,
      data: { ...m.config[0].data, slot_duration: 20 },
    });
    m.events = ['a1', 'a2', 'a3'].map((id, i) => event(i, id, '09:30', 'waiting'));
    expect(simulate(m, ms(t('10:20')), ms(t('11:00')))!).toMatchObject({
      unknown: false,
      backlogMinutes: 10,
      capacityMinutes: 40,
    });
  });
  it('reuses fractional remaining service time and counts multi-participant elapsed work once', () => {
    const m = model();
    m.config[0].data.slot_duration = 1;
    const start = '2026-10-14T09:59:30Z';
    m.events = [
      { ...event(1, 'ongoing', '09:59', 'in_progress'), at: start, service_start: start },
      event(2, 'waiting', '09:59', 'waiting'),
    ];
    m.sessions = [
      {
        ...session('s', 'ongoing', 'op', '09:59', '10:01'),
        started_at: start,
        ended_at: null,
        outcome: null,
      },
      {
        ...session('s2', 'ongoing', 'other', '09:59', '10:01'),
        started_at: start,
        ended_at: null,
        outcome: null,
      },
    ];
    m.operators.push({ id: 'other', name: 'Other' });
    m.shifts.push({
      id: 'other-shift',
      operator_id: 'other',
      started_at: t('08:00'),
      ended_at: null,
    });
    m.availability.push({ shift_id: 'other-shift', started_at: t('08:00'), ended_at: null });
    m.eligibility.push({
      operator_id: 'other',
      assignment_id: 'a',
      effective_from: t('08:00'),
      effective_to: null,
    });
    const result = simulate(m, ms(t('10:00')), ms(t('10:01')) + 30000)!;
    expect(result).toMatchObject({ unknown: false, backlogMinutes: 0, capacityMinutes: 3 });
    expect(result.assignments.find((a) => a.id === 'a')!.serviceMinutes).toBe(1.5);
    // A still-open overrun is not silently considered completed.
    m.config[0].data.slot_duration = 0.5;
    expect(simulate(m, ms(t('10:00')), ms(t('10:01')))!.reason).toBe('ongoing_unknown');
  });
  it('honors a hypothetical availability interval and disabled working days', () => {
    const m = model();
    m.sessions = [];
    m.events = Array.from({ length: 10 }, (_, i) => event(i, 'a' + i, '09:30', 'waiting'));
    m.eligibility = [
      { operator_id: 'op', assignment_id: 'a', effective_from: t('08:00'), effective_to: null },
    ];
    const scenario = simulate(m, ms(t('10:00')), ms(t('11:00')), [
      {
        operatorId: 'op',
        assignmentIds: ['a'],
        available: false,
        from: ms(t('10:30')),
        to: ms(t('10:45')),
      },
    ])!;
    expect(scenario).toMatchObject({ unknown: false, capacityMinutes: 45, backlogMinutes: 55 });
    m.config[0].data.working_hours = { wed: { enabled: false, start: '00:00', end: '23:59' } };
    expect(simulate(m, ms(t('10:00')), ms(t('11:00')))!).toMatchObject({
      unknown: false,
      capacityMinutes: 0,
      backlogMinutes: 0,
    });
    expect(snapshot(m, ms(t('10:00')))!.tickets.every((ticket) => ticket.derived_closed)).toBe(
      true,
    ); // a disabled day has no open span
    expect(m.events.every((event) => event.status === 'waiting')).toBe(true);
  });
  it('derives closure for unfinished service after midnight while preserving real records and later explicit outcomes', () => {
    const m = model();
    m.coverageStart = '2026-10-13T22:00:00Z';
    m.config.forEach((c) => (c.effective_from = m.coverageStart));
    m.events = [
      {
        ...event(1, 'carry', '08:30', 'in_progress'),
        at: '2026-10-13T23:50:00Z',
        service_start: '2026-10-13T23:50:00Z',
      },
    ];
    m.sessions = [
      {
        ...session('carry', 'carry', 'op', '09:00', '09:30'),
        started_at: '2026-10-13T23:50:00Z',
        ended_at: null,
        outcome: null,
      },
    ];
    const state = snapshot(m, ms(t('00:10')))!;
    expect(state.tickets[0]).toMatchObject({
      status: 'closed',
      recorded_status: 'in_progress',
      derived_closed: true,
    });
    expect(state.operators[0].onShift).toBe(true);
    expect(state.operators[0].serving).toHaveLength(0);
    expect(state.operators[0].unresolvedServices).toHaveLength(1);
    expect(summarize(m, ms(t('00:00')), ms(t('00:10')))!.serviceMinutes).toBeNull();
    expect(summarize(m, ms(t('00:00')), ms(t('00:10')))!.operators[0].busyMinutes).toBeNull();
    expect(simulate(m, ms(t('00:10')), ms(t('01:00')))!.reason).toBe('ongoing_unknown');
    expect(m.sessions[0].ended_at).toBeNull();
    m.events.push({
      ...event(2, 'carry', '00:20', 'completed'),
      service_start: '2026-10-13T23:50:00Z',
    });
    m.sessions[0].ended_at = t('00:20');
    m.sessions[0].outcome = 'completed';
    expect(snapshot(m, ms(t('00:30')))!.tickets[0]).toMatchObject({
      status: 'completed',
      derived_closed: false,
    });
    expect(summarize(m, ms(t('00:00')), ms(t('00:30')))!).toMatchObject({
      completed: 1,
      serviceMinutes: 20,
      averageMinutes: 30,
    });
    expect(m.shifts[0].ended_at).toBe(t('16:00')); // no invented shift boundary
  });
});
