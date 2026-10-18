import { ms, type OperationsTimeline, type TicketEvent } from '../../src/lib/operations';

/** Compact shared UI fixture: all work is on time; only allocation is uneven. */
export function workloadFixture(): OperationsTimeline {
  const at = (minute: number) =>
    new Date(ms('2026-10-15T00:00:00+04:00') + minute * 60000).toISOString();
  const model: OperationsTimeline = {
    orgId: 'org',
    timezone: 'Asia/Yerevan',
    date: '2026-10-15',
    today: '2026-10-17',
    dayStart: at(0),
    dayEnd: at(1440),
    now: at(1439),
    coverageStart: at(480),
    operators: [
      { id: 'busy', name: 'Alex' },
      { id: 'spare', name: 'Casey' },
    ],
    config: [
      {
        kind: 'queue',
        entity_id: 'sample',
        effective_from: at(480),
        effective_to: null,
        data: {
          name: 'On-time imbalance',
          status: 'active',
          timezone: 'Asia/Yerevan',
          slot_duration: 10,
          working_hours: { thu: { start: '09:00', end: '12:00' } },
        },
      },
      ...['a', 'b', 'rare'].map((id) => ({
        kind: 'assignment' as const,
        entity_id: id,
        effective_from: at(480),
        effective_to: null,
        data: { queueId: 'sample', name: id, parent_id: null },
      })),
      ...['busy', 'spare'].map((id) => ({
        kind: 'membership' as const,
        entity_id: `member-${id}`,
        effective_from: at(480),
        effective_to: null,
        data: { queueId: 'sample', operator_id: id, status: 'active' },
      })),
    ],
    eligibility: [
      ['busy', 'a'],
      ['busy', 'b'],
      ['spare', 'rare'],
    ].map(([operator_id, assignment_id]) => ({
      operator_id,
      assignment_id,
      effective_from: at(480),
      effective_to: null,
    })),
    shifts: ['busy', 'spare'].map((id) => ({
      id,
      operator_id: id,
      started_at: at(540),
      ended_at: at(720),
    })),
    availability: ['busy', 'spare'].map((id) => ({
      shift_id: id,
      started_at: at(540),
      ended_at: at(720),
    })),
    events: [],
    sessions: [],
  };
  const add = (slot: number, operator: string, assignment: string) => {
    const id = `${operator}-${slot}`;
    const e: TicketEvent = {
      id: model.events.length + 1,
      ticket_id: id,
      queue_id: 'sample',
      assignment_id: assignment,
      ticket_number: id,
      slot_start: at(slot),
      slot_end: at(slot + 10),
      ticket_created_at: at(slot - 40),
      at: at(slot - 40),
      status: 'waiting',
      service_start: null,
      completion_time: null,
      actor_id: null,
      reason: null,
      baseline: false,
    };
    model.events.push(
      e,
      {
        ...e,
        id: e.id + 1,
        at: at(slot),
        status: 'in_progress',
        service_start: at(slot),
        actor_id: operator,
      },
      {
        ...e,
        id: e.id + 2,
        at: at(slot + 8),
        status: 'completed',
        service_start: at(slot),
        completion_time: at(slot + 8),
        actor_id: operator,
      },
    );
    model.sessions.push({
      id,
      ticket_id: id,
      queue_id: 'sample',
      assignment_id: assignment,
      operator_id: operator,
      started_at: at(slot),
      ended_at: at(slot + 8),
      outcome: 'completed',
      start_known: true,
    });
  };
  for (let i = 0; i < 18; i++) add(540 + i * 10, 'busy', i % 2 ? 'b' : 'a');
  for (const minute of [540, 600, 660]) add(minute, 'spare', 'rare');
  return model;
}
