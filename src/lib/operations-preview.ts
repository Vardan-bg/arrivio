import type { OperationsTimeline, TicketEvent } from './operations';

/** Explicit sample data only; never submitted to an API or mixed into a live payload. */
export function operationsPreview(
  day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Yerevan',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date()),
): OperationsTimeline {
  const at = (hour: string) => `${day}T${hour}:00+04:00`;
  const events: TicketEvent[] = [];
  let id = 0;
  for (let n = 1; n <= 23; n++) {
    const assignment = n <= 15 ? 'banking' : 'insurance';
    const ticket = `sample-${n}`;
    events.push({
      id: ++id,
      ticket_id: ticket,
      queue_id: 'sample',
      at: at('09:00'),
      status: 'waiting',
      assignment_id: assignment,
      ticket_number: `A${n.toString().padStart(2, '0')}`,
      slot_start: null,
      ticket_created_at: at('09:00'),
      service_start: null,
      completion_time: null,
      actor_id: null,
      reason: null,
      baseline: false,
    });
    if (n <= 4) {
      events.push({
        ...events[events.length - 1],
        id: ++id,
        at: at(n <= 2 ? '09:00' : '09:40'),
        status: 'in_progress',
        service_start: at(n <= 2 ? '09:00' : '09:40'),
      });
      events.push({
        ...events[events.length - 1],
        id: ++id,
        at: at(n <= 2 ? '09:20' : '10:00'),
        status: 'completed',
        service_start: at(n <= 2 ? '09:00' : '09:40'),
        completion_time: at(n <= 2 ? '09:20' : '10:00'),
      });
    }
    if (n === 5)
      events.push({
        ...events[events.length - 1],
        id: ++id,
        at: at('11:30'),
        status: 'cancelled',
        actor_kind: 'customer',
        reason: 'cancelled_by_user',
      });
  }
  return {
    orgId: 'sample-org',
    timezone: 'Asia/Yerevan',
    dayStart: at('00:00'),
    dayEnd: new Date(new Date(at('00:00')).getTime() + 86400000).toISOString(),
    now: at('16:30'),
    coverageStart: at('08:00'),
    config: [
      {
        entity_id: 'sample',
        kind: 'queue',
        effective_from: at('08:00'),
        effective_to: null,
        data: { name: 'Riverside', status: 'active', slot_duration: 15, timezone: 'Asia/Yerevan' },
      },
      ...['banking', 'insurance'].map((entity_id) => ({
        entity_id,
        kind: 'assignment' as const,
        effective_from: at('08:00'),
        effective_to: null,
        data: { name: entity_id === 'banking' ? 'Banking' : 'Insurance', queueId: 'sample' },
      })),
    ],
    operators: [
      { id: 'alex', name: 'Alex' },
      { id: 'maria', name: 'Maria' },
      { id: 'sam', name: 'Sam' },
    ],
    eligibility: [
      ['alex', 'banking'],
      ['maria', 'banking'],
      ['maria', 'insurance'],
      ['sam', 'insurance'],
    ].map(([operator_id, assignment_id]) => ({
      operator_id,
      assignment_id,
      effective_from: at(operator_id === 'sam' ? '11:30' : '08:00'),
      effective_to: null,
    })),
    shifts: ['alex', 'maria', 'sam'].map((operator_id) => ({
      id: operator_id,
      operator_id,
      started_at: at(operator_id === 'sam' ? '11:30' : '08:00'),
      ended_at: null,
    })),
    availability: ['alex', 'maria', 'sam'].map((shift_id) => ({
      shift_id,
      started_at: at(shift_id === 'sam' ? '11:30' : '08:00'),
      ended_at: null,
    })),
    events,
    sessions: [1, 2, 3, 4].map((n) => ({
      id: `session-${n}`,
      ticket_id: `sample-${n}`,
      queue_id: 'sample',
      assignment_id: 'banking',
      operator_id: n % 2 ? 'alex' : 'maria',
      started_at: at(n <= 2 ? '09:00' : '09:40'),
      ended_at: at(n <= 2 ? '09:20' : '10:00'),
      outcome: 'completed',
      start_known: true,
    })),
  };
}
