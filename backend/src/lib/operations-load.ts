import {
  effective,
  ms,
  snapshot,
  type OperationsTimeline,
  type TicketEvent,
  type OperationsSnapshot,
} from './operations';

export type OperatorDemand = {
  id: string;
  waitingShare: number | null;
  plannedMinutes: number | null;
  lateMinutes: number | null;
  lateSlots: number | null;
};

/** Current pooled demand, not actual ticket attribution, dispatch or a clearance ETA.
 * Each waiting request contributes once across on-shift, unpaused eligible staff.
 * One operator's shares across directions/queues are added into one workload.
 * Running requests contribute their full nominal plan, never an invented remainder.
 * Delay uses only unfinished requests: clearing them automatically clears old debt. */
export function operatorDemand(
  model: OperationsTimeline,
  at: number,
  queueId?: string,
  reconstructed?: OperationsSnapshot | null,
) {
  // Callers may reuse the full organization snapshot for this same instant.
  const state = reconstructed === undefined ? snapshot(model, at) : reconstructed;
  if (!state) return null;
  const rows = new Map<string, OperatorDemand>(
    state.operators.map((op) => [
      op.id,
      {
        id: op.id,
        waitingShare: 0,
        plannedMinutes: 0,
        lateMinutes: 0,
        lateSlots: 0,
      },
    ]),
  );
  const queues = new Map(state.queues.map((queue) => [queue.entity_id, queue]));
  const assignments = new Map(
    state.assignments.map((assignment) => [assignment.entity_id, assignment]),
  );
  const pools = new Map<string, string[]>();
  for (const operator of state.operators) {
    if (!operator.onShift || !operator.available) continue;
    for (const id of new Set(operator.assignments)) {
      const assignment = assignments.get(id);
      if (
        !assignment ||
        assignment.data.archived_at ||
        (assignment.data.status && assignment.data.status !== 'active')
      )
        continue;
      const members = pools.get(id) ?? [];
      members.push(operator.id);
      pools.set(id, members);
    }
  }
  const planAt = (ticket: TicketEvent, time: number) => {
    const duration = model.config.find(
      (config) =>
        config.kind === 'queue' &&
        config.entity_id === ticket.queue_id &&
        effective(config.effective_from, config.effective_to, time),
    )?.data.slot_duration;
    return duration != null && Number.isFinite(duration) && duration > 0 ? duration : null;
  };
  const addDelay = (row: OperatorDemand, ticket: TicketEvent, plan: number | null) => {
    const bookedStart = ticket.slot_start ? ms(ticket.slot_start) : NaN;
    const bookedEnd = ticket.slot_end ? ms(ticket.slot_end) : NaN;
    const serviceStart = ticket.service_start ? ms(ticket.service_start) : NaN;
    const hasBooking =
      Number.isFinite(bookedStart) && Number.isFinite(bookedEnd) && bookedEnd > bookedStart;
    const deadline = hasBooking
      ? bookedEnd
      : Number.isFinite(serviceStart) && plan !== null
        ? serviceStart + plan * 60000
        : NaN;
    // Walk-in requests have no promised slot; absence of a slot is not lateness.
    if (!Number.isFinite(deadline)) {
      if (ticket.slot_start !== null || ticket.status === 'in_progress') {
        row.lateMinutes = null;
        row.lateSlots = null;
      }
      return;
    }
    const late = Math.max(0, (at - deadline) / 60000);
    const slotMinutes = hasBooking ? (bookedEnd - bookedStart) / 60000 : plan!;
    if (row.lateMinutes !== null) row.lateMinutes = Math.max(row.lateMinutes, late);
    if (row.lateSlots !== null) row.lateSlots = Math.max(row.lateSlots, late / slotMinutes);
  };
  let unstaffedTickets = 0;
  const unknownTickets = new Set(state.demand.unknown.map((ticket) => ticket.ticket_id));
  for (const ticket of [...state.demand.due, ...state.demand.unknown]) {
    const queue = queues.get(ticket.queue_id);
    const members =
      queue?.data.status === 'active' && ticket.assignment_id
        ? (pools.get(ticket.assignment_id) ?? [])
        : [];
    if (!members.length) {
      if (!queueId || ticket.queue_id === queueId) unstaffedTickets++;
      continue;
    }
    const configuredPlan = queue?.data.slot_duration;
    const plan =
      configuredPlan != null && Number.isFinite(configuredPlan) && configuredPlan > 0
        ? configuredPlan
        : null;
    for (const id of members) {
      const row = rows.get(id)!;
      if (!queueId || ticket.queue_id === queueId) {
        if (unknownTickets.has(ticket.ticket_id)) row.waitingShare = null;
        else if (row.waitingShare !== null) row.waitingShare += 1 / members.length;
      }
      if (plan === null || unknownTickets.has(ticket.ticket_id)) row.plannedMinutes = null;
      else if (row.plannedMinutes !== null) row.plannedMinutes += plan / members.length;
      addDelay(row, ticket, plan);
    }
  }
  const serving = new Map(
    state.tickets
      .filter((ticket) => ticket.status === 'in_progress')
      .map((ticket) => [ticket.ticket_id, ticket]),
  );
  const seenParticipants = new Set<string>();
  const observedTickets = new Set<string>();
  for (const operator of state.operators) {
    const row = rows.get(operator.id)!;
    if (operator.unresolvedServices.length) {
      // Read-time closure cannot establish a real service finish or spare capacity.
      row.plannedMinutes = row.lateMinutes = row.lateSlots = null;
    }
    for (const session of operator.serving) {
      const ticket = serving.get(session.ticket_id);
      if (!ticket || seenParticipants.has(operator.id + ':' + ticket.ticket_id)) continue;
      seenParticipants.add(operator.id + ':' + ticket.ticket_id);
      observedTickets.add(ticket.ticket_id);
      const plan = ticket.service_start ? planAt(ticket, ms(ticket.service_start)) : null;
      if (plan === null || session.start_known === false) row.plannedMinutes = null;
      else if (row.plannedMinutes !== null) row.plannedMinutes += plan;
      addDelay(row, ticket, plan);
    }
  }
  for (const ticket of serving.values()) {
    if (observedTickets.has(ticket.ticket_id)) continue;
    // Work without a recorded participant cannot be assigned to a convenient dog.
    for (const operator of state.operators)
      if (operator.assignments.includes(ticket.assignment_id ?? '')) {
        const row = rows.get(operator.id)!;
        row.plannedMinutes = row.lateMinutes = row.lateSlots = null;
      }
  }
  return { operators: [...rows.values()], unstaffedTickets };
}

/** Current overdue time in booked-slot units; thresholds are display bands, not SLA. */
export function operatorLoadColor(slots: number | null): string {
  if (slots === null) return '#9ca3af';
  const stops = [
    [34, 197, 94],
    [234, 179, 8],
    [249, 115, 22],
    [220, 38, 38],
    [127, 29, 29],
  ];
  const scaled = (Math.max(0, Math.min(3, slots)) / 3) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(scaled));
  const fraction = scaled - i;
  return (
    '#' +
    stops[i]
      .map((channel, j) =>
        Math.round(channel + (stops[i + 1][j] - channel) * fraction)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
