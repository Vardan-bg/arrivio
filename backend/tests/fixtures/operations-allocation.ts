import type { OperationsTimeline, TicketEvent } from '../../src/lib/operations';

/** A real allocation trade-off: long work is already queued when a shorter
 * category peaks. All attendance is fixed; there is no paused reserve to recall. */
export function allocationFixture(): OperationsTimeline {
  const at = (time: string) => `2026-10-15T${time}:00+04:00`;
  const m: OperationsTimeline = {
    orgId: 'sample-org',
    timezone: 'Asia/Yerevan',
    date: '2026-10-15',
    today: '2026-10-16',
    dayStart: at('00:00'),
    dayEnd: '2026-10-16T00:00:00+04:00',
    now: at('16:30'),
    coverageStart: at('08:00'),
    config: [
      {
        entity_id: 'sample',
        kind: 'queue',
        effective_from: at('08:00'),
        effective_to: null,
        data: {
          name: 'Queue',
          status: 'active',
          mode: 'booking',
          slot_duration: 2,
          timezone: 'Asia/Yerevan',
        },
      },
      ...['banking', 'insurance'].map((id) => ({
        entity_id: id,
        kind: 'assignment' as const,
        effective_from: at('08:00'),
        effective_to: null,
        data: { queueId: 'sample', name: id === 'banking' ? 'Banking' : 'Insurance' },
      })),
    ],
    operators: [
      { id: 'alex', name: 'Alex' },
      { id: 'maria', name: 'Maria' },
      { id: 'sam', name: 'Sam' },
    ],
    eligibility: [],
    shifts: [],
    availability: [],
    events: [],
    sessions: [],
  };
  for (const o of m.operators) {
    m.shifts.push({ id: o.id, operator_id: o.id, started_at: at('08:00'), ended_at: at('17:00') });
    m.availability.push({ shift_id: o.id, started_at: at('08:00'), ended_at: at('17:00') });
    for (const assignment_id of o.id === 'alex' ? ['banking'] : ['banking', 'insurance'])
      m.eligibility.push({
        operator_id: o.id,
        assignment_id,
        effective_from: at('08:00'),
        effective_to: null,
      });
  }
  const event = (ticket_id: string, assignment_id: string, time: string): TicketEvent => ({
    id: m.events.length,
    ticket_id,
    queue_id: 'sample',
    assignment_id,
    ticket_number: ticket_id,
    at: time,
    slot_start: time,
    ticket_created_at: time,
    status: 'waiting',
    service_start: null,
    completion_time: null,
    actor_id: null,
    reason: null,
    baseline: false,
  });
  for (const [assignment_id, duration] of [
    ['banking', 10],
    ['insurance', 2],
  ] as const)
    for (let i = 0; i < 8; i++) {
      const ticket_id = `history-${assignment_id}-${i}`,
        start = new Date(at('08:00')).getTime() + i * duration * 60000,
        end = start + duration * 60000;
      const e = event(ticket_id, assignment_id, new Date(start).toISOString());
      m.events.push(e, {
        ...e,
        id: e.id + 1,
        status: 'completed',
        at: new Date(end).toISOString(),
        service_start: e.at,
        completion_time: new Date(end).toISOString(),
      });
      m.sessions.push({
        id: ticket_id,
        ticket_id,
        assignment_id,
        queue_id: 'sample',
        operator_id: assignment_id === 'banking' ? 'alex' : 'maria',
        started_at: e.at,
        ended_at: new Date(end).toISOString(),
        outcome: 'completed',
      });
    }
  for (let i = 0; i < 24; i++) {
    const assignment = i < 16 ? 'banking' : 'insurance';
    m.events.push({
      ...event(`waiting-${i}`, assignment, at('10:50')),
      slot_start: at(i < 16 ? '11:00' : '11:05'),
    });
  }
  return m;
}
