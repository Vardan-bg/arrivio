import { queueClosingTime, queueIsWorking, type WorkingHours } from './operations-time';
export {
  queueClosingTime,
  operationsTimeCandidates,
  localDateKey,
  nextDate,
  validOperationsDate,
} from './operations-time';
/** Pure, shared Operations Room model. UTC half-open intervals throughout. */
export type Config = {
  entity_id: string;
  kind: 'queue' | 'assignment' | 'membership';
  effective_from: string;
  effective_to: string | null;
  data: {
    name?: string | null;
    queueId?: string | null;
    status?: string;
    mode?: string;
    archived_at?: string | null;
    parent_id?: string | null;
    operator_id?: string;
    slot_duration?: number | null;
    capacity?: number | null;
    operator_count?: number;
    timezone?: string;
    working_hours?: WorkingHours;
  };
};
export type Eligibility = {
  operator_id: string;
  assignment_id: string;
  effective_from: string;
  effective_to: string | null;
};
export type Shift = {
  id: string;
  operator_id: string;
  started_at: string;
  ended_at: string | null;
};
export type Availability = { shift_id: string; started_at: string; ended_at: string | null };
export type TicketEvent = {
  id: number;
  ticket_id: string;
  queue_id: string;
  at: string;
  status: string;
  assignment_id: string | null;
  ticket_number: string | null;
  slot_start: string | null;
  slot_end?: string | null;
  ticket_created_at?: string | null;
  service_start: string | null;
  completion_time: string | null;
  actor_id: string | null;
  reason: string | null;
  baseline: boolean;
  actor_kind?: 'staff' | 'customer' | 'unknown';
};
export type Session = {
  id: string;
  ticket_id: string;
  queue_id: string;
  assignment_id: string | null;
  operator_id: string | null;
  started_at: string;
  ended_at: string | null;
  outcome: string | null;
  start_known?: boolean;
};
export type OperationsTimeline = {
  orgId: string;
  timezone: string;
  dayStart: string;
  dayEnd: string;
  now: string;
  coverageStart: string;
  date?: string;
  today?: string;
  historyStatus?: 'complete' | 'partial' | 'missing';
  latestDate?: string;
  serverNow?: string;
  nextDayAvailableAt?: string;
  config: Config[];
  eligibility: Eligibility[];
  shifts: Shift[];
  availability: Availability[];
  events: TicketEvent[];
  sessions: Session[];
  operators: { id: string; name: string }[];
};
export const activeStatuses = new Set(['waiting', 'called', 'in_progress']);
export type SnapshotTicket = TicketEvent & {
  recorded_status: string;
  derived_closed: boolean;
  day_unknown: boolean;
  service_end_unknown: boolean;
  derived_close_at: string | null;
};
/** Read-time presentation only. No outcome, service completion or shift end is written. */
export function effectiveTicketState(
  ticket: TicketEvent,
  at: number,
  timezone?: string,
  workingHours?: WorkingHours,
): SnapshotTicket {
  const result = {
    ...ticket,
    recorded_status: ticket.status,
    derived_closed: false,
    day_unknown: false,
    service_end_unknown: false,
    derived_close_at: null as string | null,
  };
  if (!activeStatuses.has(ticket.status)) return result;
  const anchor =
    ticket.status === 'in_progress'
      ? (ticket.service_start ?? ticket.slot_start ?? ticket.ticket_created_at)
      : (ticket.slot_start ?? ticket.ticket_created_at);
  if (!timezone || !anchor || !Number.isFinite(ms(anchor))) return { ...result, day_unknown: true };
  try {
    let close = queueClosingTime({ timezone, working_hours: workingHours }, ms(anchor));
    // A real service started after closing is explicit evidence of overtime.
    if (ticket.status === 'in_progress' && close !== null && close <= ms(anchor))
      close = queueClosingTime({ timezone }, ms(anchor));
    if (close === null) return { ...result, day_unknown: true };
    if (at >= close)
      return {
        ...result,
        status: 'closed',
        derived_closed: true,
        service_end_unknown: ticket.status === 'in_progress',
        derived_close_at: new Date(close).toISOString(),
      };
  } catch {
    return { ...result, day_unknown: true };
  }
  return result;
}
/** Ticket demand is not a physical-presence count. Staff calls are actionable
 * immediately; uncalled appointments enter due demand at their recorded slot. */
export function waitingDemand(tickets: TicketEvent[], at: number, dayEnd: number) {
  const demand = {
    due: [] as TicketEvent[],
    laterToday: [] as TicketEvent[],
    otherDay: [] as TicketEvent[],
    unknown: [] as TicketEvent[],
    pastScheduled: [] as TicketEvent[],
  };
  for (const ticket of tickets) {
    if (!['waiting', 'called'].includes(ticket.status)) continue;
    if ('day_unknown' in ticket && ticket.day_unknown) demand.unknown.push(ticket);
    else if (ticket.status === 'called' || ticket.slot_start === null) demand.due.push(ticket);
    else {
      const slot = ms(ticket.slot_start);
      if (!Number.isFinite(slot)) demand.unknown.push(ticket);
      else if (slot <= at) demand.due.push(ticket);
      else if (slot < dayEnd) demand.laterToday.push(ticket);
      else demand.otherDay.push(ticket);
    }
  }
  // Only a recorded booked interval can establish overdue timing. Waiting within
  // that interval is normal; missing ends remain unknown, never assumed late.
  demand.pastScheduled = demand.due.filter(
    (ticket) =>
      ticket.slot_start !== null &&
      Number.isFinite(ms(ticket.slot_start)) &&
      ticket.slot_end != null &&
      Number.isFinite(ms(ticket.slot_end)) &&
      ms(ticket.slot_end) > ms(ticket.slot_start) &&
      ms(ticket.slot_end) <= at,
  );
  return demand;
}
export const ms = (t: string) => new Date(t).getTime();
export const effective = (start: string, end: string | null, at: number) =>
  ms(start) <= at && (end === null || at < ms(end));

/** Coverage is evidence, never a request to backfill with present configuration. */
export function queueHistoryCoverage(
  model: OperationsTimeline,
  from: number,
  to: number,
  queueId?: string,
) {
  const rows = model.config.filter(
    (c) => c.kind === 'queue' && (!queueId || c.entity_id === queueId),
  );
  const ids = queueId ? [queueId] : [...new Set(rows.map((c) => c.entity_id))];
  if (!ids.length || to < ms(model.coverageStart)) return 'missing' as const;
  let partial = from < ms(model.coverageStart),
    any = false;
  for (const id of ids) {
    let cursor = from;
    for (const row of rows
      .filter((c) => c.entity_id === id)
      .sort((a, b) => ms(a.effective_from) - ms(b.effective_from))) {
      const left = Math.max(from, ms(row.effective_from), ms(model.coverageStart));
      const right = Math.min(to, row.effective_to ? ms(row.effective_to) : to);
      if (right < left) continue;
      any = true;
      if (left > cursor) partial = true;
      cursor = Math.max(cursor, right);
    }
    if (cursor < to) partial = true;
  }
  return !any ? ('missing' as const) : partial ? ('partial' as const) : ('complete' as const);
}
export function overlap(start: string, end: string | null, from: number, to: number) {
  return Math.max(0, Math.min(end ? ms(end) : to, to) - Math.max(ms(start), from)) / 60000;
}
export function unionMinutes(
  intervals: { started_at: string; ended_at: string | null }[],
  from: number,
  to: number,
) {
  const ranges = intervals
    .map((i) => [Math.max(ms(i.started_at), from), Math.min(i.ended_at ? ms(i.ended_at) : to, to)])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  let total = 0,
    end = from;
  for (const [a, b] of ranges) {
    total += Math.max(0, b - Math.max(a, end));
    end = Math.max(end, b);
  }
  return total / 60000;
}
function groupBy<T, K>(rows: T[], key: (row: T) => K) {
  const groups = new Map<K, T[]>();
  for (const row of rows) {
    const k = key(row);
    const group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  return groups;
}
function durationStats(samples: Session[][]) {
  const durations = samples
    .map((ss) => unionMinutes(ss, -Infinity, Infinity))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  return {
    durationSamples: durations.length,
    averageMinutes: durations.length
      ? durations.reduce((a, b) => a + b, 0) / durations.length
      : null,
    medianMinutes: durations.length
      ? (durations[Math.floor((durations.length - 1) / 2)] +
          durations[Math.floor(durations.length / 2)]) /
        2
      : null,
  };
}
function staffingAt(model: OperationsTimeline, at: number) {
  const config = model.config.filter((c) => effective(c.effective_from, c.effective_to, at));
  const queues = config.filter((c) => c.kind === 'queue');
  const assignments = config.filter((c) => c.kind === 'assignment');
  const eligibility = model.eligibility.filter((e) =>
    effective(e.effective_from, e.effective_to, at),
  );
  const shifts = model.shifts.filter((s) => effective(s.started_at, s.ended_at, at));
  const operators = model.operators.map((o) => ({
    ...o,
    assignments: eligibility.filter((e) => e.operator_id === o.id).map((e) => e.assignment_id),
    // Allocation is the existing qualification primitive. A new scenario link is
    // an explicit assumption, limited to the operator's recorded queue membership.
    assignableAssignments: assignments
      .filter(
        (a) => !a.data.archived_at && !assignments.some((c) => c.data.parent_id === a.entity_id),
      )
      .filter(
        (a) =>
          eligibility.some((e) => e.operator_id === o.id && e.assignment_id === a.entity_id) ||
          config.some(
            (m) =>
              m.kind === 'membership' &&
              m.data.operator_id === o.id &&
              m.data.status === 'active' &&
              (!a.data.queueId || m.data.queueId === a.data.queueId),
          ),
      )
      .map((a) => a.entity_id),
    onShift: shifts.some((s) => s.operator_id === o.id),
    available: shifts.some(
      (s) =>
        s.operator_id === o.id &&
        model.availability.some(
          (a) => a.shift_id === s.id && effective(a.started_at, a.ended_at, at),
        ),
    ),
    serving: model.sessions.filter(
      (s) => s.operator_id === o.id && effective(s.started_at, s.ended_at, at),
    ),
  }));

  return { queues, assignments, operators, eligibility };
}
export type OperationsSnapshot = Omit<ReturnType<typeof staffingAt>, 'operators'> & {
  operators: (ReturnType<typeof staffingAt>['operators'][number] & {
    unresolvedServices: Session[];
  })[];
  tickets: SnapshotTicket[];
  demand: ReturnType<typeof waitingDemand>;
};

/** Scope one already reconstructed organization snapshot without replaying its history. */
export function scopeOperationsSnapshot(
  state: OperationsSnapshot | null,
  queueId: string | undefined,
  at: number,
  dayEnd: number,
): OperationsSnapshot | null {
  if (!state || !queueId) return state;
  const tickets = state.tickets.filter((ticket) => ticket.queue_id === queueId);
  return {
    ...state,
    queues: state.queues.filter((queue) => queue.entity_id === queueId),
    assignments: state.assignments.filter(
      (assignment) => !assignment.data.queueId || assignment.data.queueId === queueId,
    ),
    tickets,
    demand: waitingDemand(tickets, at, dayEnd),
  };
}

export function snapshot(
  model: OperationsTimeline,
  at: number,
  queueId?: string,
): OperationsSnapshot | null {
  if (!Number.isFinite(at) || at < ms(model.coverageStart) || at > ms(model.now)) return null;
  const staffing = staffingAt(model, at);
  const latest = new Map<string, TicketEvent>();
  for (const e of [...model.events].sort((a, b) => ms(a.at) - ms(b.at) || a.id - b.id))
    if (ms(e.at) <= at) latest.set(e.ticket_id, e);
  const queueZones = new Map(
    staffing.queues.map((q) => [q.entity_id, q.data.timezone ?? model.timezone]),
  );
  const allTickets = [...latest.values()].map((ticket) =>
    effectiveTicketState(
      ticket,
      at,
      queueZones.get(ticket.queue_id),
      staffing.queues.find((q) => q.entity_id === ticket.queue_id)?.data.working_hours,
    ),
  );
  const closed = new Set(
    allTickets.filter((ticket) => ticket.derived_closed).map((ticket) => ticket.ticket_id),
  );
  return scopeOperationsSnapshot(
    {
      ...staffing,
      operators: staffing.operators.map((op) => ({
        ...op,
        unresolvedServices: op.serving.filter((s) => closed.has(s.ticket_id)),
        serving: op.serving.filter((s) => !closed.has(s.ticket_id)),
      })),
      tickets: allTickets,
      demand: waitingDemand(allTickets, at, ms(model.dayEnd)),
    },
    queueId,
    at,
    ms(model.dayEnd),
  );
}
export function summarize(model: OperationsTimeline, from: number, to: number, queueId?: string) {
  if (
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    from < ms(model.coverageStart) ||
    to > ms(model.now) ||
    to <= from
  )
    return null;
  const initial = snapshot(model, from, queueId)!;
  const exposed = new Set(
    initial.tickets.filter((t) => activeStatuses.has(t.status)).map((t) => t.ticket_id),
  );
  const outcomes = new Map<string, TicketEvent>();
  // The bucket includes its left boundary: previous state must be strictly earlier.
  const last = new Map<string, string>();
  for (const e of [...model.events].sort((a, b) => ms(a.at) - ms(b.at) || a.id - b.id)) {
    if (ms(e.at) < from && (!queueId || e.queue_id === queueId)) last.set(e.ticket_id, e.status);
  }
  for (const e of [...model.events].sort((a, b) => ms(a.at) - ms(b.at) || a.id - b.id)) {
    if (ms(e.at) < from || ms(e.at) >= to || (queueId && e.queue_id !== queueId)) continue;
    const queue = model.config.find(
      (c) =>
        c.kind === 'queue' &&
        c.entity_id === e.queue_id &&
        effective(c.effective_from, c.effective_to, ms(e.at)),
    );
    if (
      effectiveTicketState(
        e,
        ms(e.at),
        queue ? (queue.data.timezone ?? model.timezone) : undefined,
        queue?.data.working_hours,
      ).status !== 'closed'
    )
      exposed.add(e.ticket_id);
    if (!e.baseline && e.status !== last.get(e.ticket_id) && !activeStatuses.has(e.status))
      outcomes.set(e.ticket_id, e);
    last.set(e.ticket_id, e.status);
  }
  const terminal = [...outcomes.values()];
  const cancelled = terminal.filter((t) => t.status === 'cancelled' && t.reason !== 'expired');
  const completed = terminal.filter((t) => t.status === 'completed');
  const ending = snapshot(model, to)!;
  const closedAtEnd = new Set(
    ending.tickets.filter((t) => t.derived_closed).map((t) => t.ticket_id),
  );
  const unresolved = model.sessions.filter(
    (s) => closedAtEnd.has(s.ticket_id) && effective(s.started_at, s.ended_at, to - 1),
  );
  const unresolvedIds = new Set(unresolved.map((s) => s.id));
  const cutoffs = new Map(
    ending.tickets.filter((t) => t.derived_close_at).map((t) => [t.ticket_id, t.derived_close_at!]),
  );
  const measuredSessions = model.sessions.map((s) =>
    unresolvedIds.has(s.id) ? { ...s, ended_at: cutoffs.get(s.ticket_id)! } : s,
  );
  const unknownTime = unresolved.filter((s) => to > Math.max(from, ms(cutoffs.get(s.ticket_id)!)));
  const sessions = measuredSessions.filter(
    (s) => (!queueId || s.queue_id === queueId) && overlap(s.started_at, s.ended_at, from, to) > 0,
  );
  const byTicket = groupBy(sessions, (s) => s.ticket_id);
  const allByTicket = groupBy(
    model.sessions.filter((s) => !queueId || s.queue_id === queueId),
    (s) => s.ticket_id,
  );
  // Elapsed request minutes are unioned across participants. Staff minutes remain separate.
  const serviceMinutes = [...byTicket.values()].reduce((n, s) => n + unionMinutes(s, from, to), 0);
  // Full request duration is not the last redirect segment or a bucket's clipped time.
  // The day payload may lack earlier segments; require evidence of the actual start.
  const finishedRecords = terminal
    .filter((e) => e.status === 'completed' || e.status === 'cancelled')
    .map((e) => ({
      event: e,
      sessions: allByTicket.get(e.ticket_id) ?? [],
    }))
    .filter(
      ({ event, sessions: ss }) =>
        event.service_start &&
        ss.length > 0 &&
        ss.every((s) => s.ended_at !== null && s.start_known !== false) &&
        Math.abs(Math.min(...ss.map((s) => ms(s.started_at))) - ms(event.service_start!)) < 1000 &&
        ss.some(
          (s) =>
            s.outcome === event.status &&
            s.ended_at &&
            Math.abs(ms(s.ended_at) - ms(event.at)) < 1000,
        ),
    );
  const finished = finishedRecords.map(({ sessions: ss }) => ss);
  // Averages describe known, completed work only. Operator durations measure the
  // operator's own participation; assignment durations union shared participants.
  const assignmentSamples = new Map<string | null, Session[][]>();
  const operatorSamples = new Map<string, Session[][]>();
  const operatorAssignmentSamples = new Map<string, Map<string | null, Session[][]>>();
  for (const record of finishedRecords.filter((r) => r.event.status === 'completed')) {
    for (const [id, ss] of groupBy(record.sessions, (s) => s.assignment_id)) {
      if (!assignmentSamples.has(id)) assignmentSamples.set(id, []);
      assignmentSamples.get(id)!.push(ss);
    }
    for (const [id, ss] of groupBy(record.sessions, (s) => s.operator_id)) {
      if (!id) continue;
      if (!operatorSamples.has(id)) operatorSamples.set(id, []);
      operatorSamples.get(id)!.push(ss);
      if (!operatorAssignmentSamples.has(id)) operatorAssignmentSamples.set(id, new Map());
      const byAssignment = operatorAssignmentSamples.get(id)!;
      for (const [assignment, rows] of groupBy(ss, (s) => s.assignment_id)) {
        if (!byAssignment.has(assignment)) byAssignment.set(assignment, []);
        byAssignment.get(assignment)!.push(rows);
      }
    }
  }
  const durations = finished
    .map((ss) => unionMinutes(ss, -Infinity, Infinity))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const mean = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null;
  const median = durations.length
    ? (durations[Math.floor((durations.length - 1) / 2)] +
        durations[Math.floor(durations.length / 2)]) /
      2
    : null;
  const assignmentIds = new Set([
    ...model.config
      .filter(
        (c) =>
          c.kind === 'assignment' &&
          (!queueId || !c.data.queueId || c.data.queueId === queueId) &&
          ms(c.effective_from) < to &&
          (!c.effective_to || ms(c.effective_to) > from),
      )
      .map((c) => c.entity_id),
    ...terminal.map((t) => t.assignment_id),
    ...sessions.map((s) => s.assignment_id),
  ]);
  const assignments = [...assignmentIds].map((id) => {
    const rows = sessions.filter((s) => s.assignment_id === id);
    const tickets = new Map<string, Session[]>();
    for (const s of rows) tickets.set(s.ticket_id, [...(tickets.get(s.ticket_id) ?? []), s]);
    return {
      id,
      completed: completed.filter((t) => t.assignment_id === id).length,
      cancelled: cancelled.filter((t) => t.assignment_id === id).length,
      ...durationStats(assignmentSamples.get(id) ?? []),
      serviceMinutesIncomplete: unknownTime.some(
        (s) => s.assignment_id === id && (!queueId || s.queue_id === queueId),
      ),
      serviceMinutes: rows.length
        ? [...tickets.values()].reduce((n, ss) => n + unionMinutes(ss, from, to), 0)
        : null,
    };
  });
  const participants = new Map<string, Set<string>>();
  for (const e of completed)
    for (const s of allByTicket.get(e.ticket_id) ?? []) {
      if (!s.operator_id || overlap(s.started_at, s.ended_at, -Infinity, ms(e.at)) <= 0) continue;
      if (!participants.has(s.operator_id)) participants.set(s.operator_id, new Set());
      participants.get(s.operator_id)!.add(e.ticket_id);
    }
  const workByOperator = groupBy(
    measuredSessions.filter((s) => overlap(s.started_at, s.ended_at, from, to) > 0),
    (s) => s.operator_id,
  );
  const selectedByOperator = groupBy(sessions, (s) => s.operator_id);
  const shiftsByOperator = groupBy(model.shifts, (s) => s.operator_id);
  const availabilityByShift = groupBy(model.availability, (a) => a.shift_id);
  const operators = model.operators.map((o) => {
    const ss = selectedByOperator.get(o.id) ?? [];
    const participationCount = participants.get(o.id)?.size ?? 0;
    const observed = ss.length > 0 || participationCount > 0;
    const allWork = workByOperator.get(o.id) ?? [];
    const unknownWork = unknownTime.some((s) => s.operator_id === o.id);
    // Availability includes serving time and excludes pauses. Clip to the parent
    // shift as well, so malformed or missing history never invents capacity.
    const available = (shiftsByOperator.get(o.id) ?? []).flatMap((s) =>
      (availabilityByShift.get(s.id) ?? []).map((a) => ({
        started_at: new Date(Math.max(ms(s.started_at), ms(a.started_at))).toISOString(),
        ended_at: new Date(
          Math.min(s.ended_at ? ms(s.ended_at) : to, a.ended_at ? ms(a.ended_at) : to, to),
        ).toISOString(),
      })),
    );
    const availableMinutes = unionMinutes(available, from, to);
    const totalBusyMinutes = unionMinutes(allWork, from, to);
    const coveredBusyMinutes =
      totalBusyMinutes + availableMinutes - unionMinutes([...allWork, ...available], from, to);
    const busyMinutes = observed ? unionMinutes(ss, from, to) : null;
    return {
      ...o,
      busyMinutes,
      busyMinutesIncomplete: unknownWork,
      completedParticipations: observed ? participationCount : null,
      ...durationStats(operatorSamples.get(o.id) ?? []),
      availableMinutes: availableMinutes > 0 ? availableMinutes : null,
      totalBusyMinutes: allWork.length ? totalBusyMinutes : null,
      otherQueueMinutes:
        queueId && allWork.length
          ? unionMinutes(
              allWork.filter((s) => s.queue_id !== queueId),
              from,
              to,
            )
          : null,
      // Do not silently cap inconsistent data at 100%, or treat no observations as idle.
      busyShare:
        allWork.length &&
        !unknownWork &&
        allWork.every((s) => s.start_known !== false) &&
        availableMinutes > 0 &&
        Math.abs(totalBusyMinutes - coveredBusyMinutes) < 1e-6
          ? totalBusyMinutes / availableMinutes
          : null,
      assignments: assignments.map((a) => ({
        id: a.id,
        ...durationStats(operatorAssignmentSamples.get(o.id)?.get(a.id) ?? []),
        minutesIncomplete: unknownTime.some(
          (s) => s.operator_id === o.id && s.assignment_id === a.id,
        ),
        minutes: unionMinutes(
          ss.filter((s) => s.assignment_id === a.id),
          from,
          to,
        ),
      })),
    };
  });
  return {
    exposed: exposed.size,
    completed: completed.length,
    cancelled: cancelled.length,
    expired: terminal.filter((t) => t.status === 'cancelled' && t.reason === 'expired').length,
    noShow: terminal.filter((t) => t.status === 'no_show').length,
    cancellationRate: exposed.size ? cancelled.length / exposed.size : null,
    beforeService: cancelled.filter((t) => !t.service_start).length,
    duringService: cancelled.filter((t) => t.service_start).length,
    cancellations: cancelled,
    serviceMinutesIncomplete: unknownTime.some((s) => !queueId || s.queue_id === queueId),
    serviceMinutes: sessions.length ? serviceMinutes : null,
    unAttributedMinutes: [...byTicket.values()].reduce(
      (n, ss) =>
        n +
        unionMinutes(
          ss.filter((s) => s.operator_id === null),
          from,
          to,
        ),
      0,
    ),
    averageMinutes: mean,
    medianMinutes: median,
    assignments,
    operators,
  };
}
export type StaffOverride = {
  operatorId: string;
  assignmentIds: string[];
  available: boolean;
  from?: number;
  to?: number;
};
export type SimulationResult = {
  unknown: boolean;
  backlogMinutes: number | null;
  capacityMinutes: number | null;
  assignments: { id: string; serviceMinutes: number; backlogMinutes: number }[];
  reason?: 'duration_unknown' | 'ongoing_unknown' | 'scenario_limit' | 'demand_unknown';
};
/** Deterministic event-driven estimate. Recorded staffing changes are used through
 * model.now; beyond it the last observed staffing continues. No invented arrivals. */
export function simulate(
  model: OperationsTimeline,
  at: number,
  end: number,
  overrides: StaffOverride[] = [],
  queueId?: string,
): SimulationResult | null {
  const base = snapshot(model, at);
  if (!base || !Number.isFinite(end) || end <= at || end > ms(model.dayEnd)) return null;
  const unknown = (reason: SimulationResult['reason']): SimulationResult => ({
    unknown: true,
    reason,
    backlogMinutes: null,
    capacityMinutes: null,
    assignments: [],
  });
  if (
    base.tickets.some((ticket) => ticket.service_end_unknown) ||
    base.operators.some((op) => op.unresolvedServices.length)
  )
    return unknown('ongoing_unknown');
  if (base.demand.unknown.length) return unknown('demand_unknown');
  for (const o of overrides) {
    const op = base.operators.find((p) => p.id === o.operatorId);
    if (
      !op ||
      o.assignmentIds.some(
        (id) => !op.assignableAssignments.includes(id) && !op.assignments.includes(id),
      ) ||
      (o.from !== undefined && !Number.isFinite(o.from)) ||
      (o.to !== undefined && !Number.isFinite(o.to))
    )
      throw new Error('ineligible_operator');
  }
  type Job = {
    id: string;
    queueId: string;
    assignmentId: string | null;
    arrival: number;
    order: number;
    remaining: number | null;
    participants: string[];
    actual: boolean;
  };
  const firstObserved = new Map<string, number>();
  for (const e of model.events)
    if (ms(e.at) <= at)
      firstObserved.set(
        e.ticket_id,
        Math.min(firstObserved.get(e.ticket_id) ?? Infinity, ms(e.at)),
      );
  const jobs: Job[] = base.tickets
    .filter((t) => activeStatuses.has(t.status))
    .map((t) => {
      const arrival =
        t.status === 'in_progress' ? at : Math.max(at, t.slot_start ? ms(t.slot_start) : at);
      return {
        id: t.ticket_id,
        queueId: t.queue_id,
        assignmentId: t.assignment_id,
        arrival,
        order: t.slot_start ? ms(t.slot_start) : (firstObserved.get(t.ticket_id) ?? at),
        remaining: null,
        participants: [],
        actual: t.status === 'in_progress',
      };
    })
    .filter((j) => j.arrival < end)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  for (const job of jobs.filter((j) => j.actual)) {
    const ticket = base.tickets.find((t) => t.ticket_id === job.id)!;
    const sessions = model.sessions.filter((s) => s.ticket_id === job.id && ms(s.started_at) <= at);
    const active = sessions.filter((s) => effective(s.started_at, s.ended_at, at));
    const config = ticket.service_start
      ? model.config.find(
          (c) =>
            c.kind === 'queue' &&
            c.entity_id === job.queueId &&
            effective(c.effective_from, c.effective_to, ms(ticket.service_start!)),
        )
      : undefined;
    const planned = config?.data.slot_duration;
    if (
      !ticket.service_start ||
      !planned ||
      planned <= 0 ||
      !sessions.length ||
      sessions.some((s) => s.start_known === false) ||
      Math.abs(Math.min(...sessions.map((s) => ms(s.started_at))) - ms(ticket.service_start)) >=
        1000 ||
      !active.length ||
      active.some((s) => !s.operator_id)
    )
      return unknown('ongoing_unknown');
    job.remaining = planned - unionMinutes(sessions, -Infinity, at);
    if (job.remaining <= 0) return unknown('ongoing_unknown'); // An overrun is never assumed complete.
    job.participants = [...new Set(active.map((s) => s.operator_id!))];
  }
  const byAssignment = new Map<string | null, Job[]>();
  for (const job of jobs) {
    const rows = byAssignment.get(job.assignmentId) ?? [];
    rows.push(job);
    byAssignment.set(job.assignmentId, rows);
  }
  // An event may affect configuration/capacity at an exact fractional minute.
  const changes = new Set<number>([at, end]);
  const actualChanges = new Set<number>();
  const add = (time: number, actual = false) => {
    if (time > at && time < end) {
      changes.add(time);
      if (actual && time <= ms(model.now)) actualChanges.add(time);
    }
  };
  for (const row of [...model.config, ...model.eligibility]) {
    add(ms(row.effective_from), true);
    if (row.effective_to) add(ms(row.effective_to), true);
  }
  for (const row of [...model.shifts, ...model.availability]) {
    add(ms(row.started_at), true);
    if (row.ended_at) add(ms(row.ended_at), true);
  }
  for (const o of overrides) {
    if (o.from !== undefined) add(o.from);
    if (o.to !== undefined) add(o.to);
  }
  for (const job of jobs) add(job.arrival);
  const hasSchedule = model.config.some(
    (c) => c.kind === 'queue' && c.data.working_hours && Object.keys(c.data.working_hours).length,
  );
  if (hasSchedule) for (let t = Math.floor(at / 60000) * 60000 + 60000; t < end; t += 60000) add(t);
  const boundaries = [...changes].sort((a, b) => a - b);
  let nextBoundary = 1,
    time = at,
    capacityMinutes = 0,
    work = 0;
  let staffing = staffingAt(model, at);
  const knownAssignments = new Map(base.assignments.map((a) => [a.entity_id, a]));
  const used = new Map<string, number>();
  const running = new Map<string, Job>(jobs.filter((j) => j.actual).map((j) => [j.id, j]));
  const heads = new Map<string | null, number>();
  while (time < end) {
    if (actualChanges.has(time)) staffing = staffingAt(model, Math.min(time, ms(model.now)));
    const queues = new Map(staffing.queues.map((q) => [q.entity_id, q]));
    const assignments = staffing.assignments.filter(
      (a) =>
        !a.data.archived_at && !staffing.assignments.some((c) => c.data.parent_id === a.entity_id),
    );
    for (const a of assignments) knownAssignments.set(a.entity_id, a);
    const open = (queueId: string) => {
      const q = queues.get(queueId);
      return q?.data.status === 'active' && isWorking(q.data, time);
    };
    const workers = staffing.operators
      .map((op) => {
        const o = overrides.find(
          (o) => o.operatorId === op.id && time >= (o.from ?? at) && time < (o.to ?? end),
        );
        const allowed = (o?.assignmentIds ?? op.assignments).filter(
          (id) =>
            (o ? op.assignableAssignments : op.assignments).includes(id) &&
            assignments.some((a) => a.entity_id === id),
        );
        return { id: op.id, available: o?.available ?? op.available, allowed };
      })
      .sort((a, b) => a.allowed.length - b.allowed.length || a.id.localeCompare(b.id));
    const workerById = new Map(workers.map((w) => [w.id, w]));
    for (const [id, job] of running) {
      const ready = job.participants.every((id) => {
        const w = workerById.get(id);
        return w?.available && w.allowed.includes(job.assignmentId ?? '');
      });
      if (!ready) {
        if (job.actual) return unknown('ongoing_unknown'); // No invented transfer of real work.
        job.participants = [];
        running.delete(id);
      }
    }
    const busy = new Set([...running.values()].flatMap((j) => j.participants));
    for (const worker of workers) {
      if (++work > 2000000) return unknown('scenario_limit');
      if (!worker.available || busy.has(worker.id)) continue;
      let chosen: Job | undefined;
      for (const assignment of worker.allowed) {
        const rows = byAssignment.get(assignment) ?? [];
        let head = heads.get(assignment) ?? 0;
        while (head < rows.length && rows[head].remaining === 0) head++;
        heads.set(assignment, head);
        for (let i = head; i < rows.length; i++) {
          if (++work > 2000000) return unknown('scenario_limit');
          const j = rows[i];
          if (j.arrival > time) break;
          if (j.remaining === 0 || running.has(j.id) || !open(j.queueId)) continue;
          if (!chosen || j.order < chosen.order || (j.order === chosen.order && j.id < chosen.id))
            chosen = j;
          break;
        }
      }
      if (chosen) {
        if (chosen.remaining === null) {
          const duration = queues.get(chosen.queueId)?.data.slot_duration;
          if (!duration || duration <= 0) return unknown('duration_unknown');
          chosen.remaining = duration;
        }
        chosen.participants = [worker.id];
        running.set(chosen.id, chosen);
        busy.add(worker.id);
      }
    }
    while (nextBoundary < boundaries.length && boundaries[nextBoundary] <= time) nextBoundary++;
    let next = boundaries[nextBoundary] ?? end;
    for (const job of running.values()) next = Math.min(next, time + job.remaining! * 60000);
    if (next <= time) return unknown('scenario_limit');
    const minutes = (next - time) / 60000;
    for (const worker of workers) {
      if (
        worker.available &&
        (busy.has(worker.id) ||
          worker.allowed.some((id) => {
            const a = assignments.find((a) => a.entity_id === id);
            return a?.data.queueId
              ? open(a.data.queueId)
              : staffing.queues.some((q) => open(q.entity_id));
          }))
      )
        capacityMinutes += minutes;
    }
    for (const [id, job] of running) {
      const consumed = Math.min(job.remaining!, minutes);
      job.remaining = Math.max(0, job.remaining! - consumed);
      if (job.assignmentId)
        used.set(job.assignmentId, (used.get(job.assignmentId) ?? 0) + consumed);
      if (job.remaining < 1e-8) {
        job.remaining = 0;
        job.participants = [];
        running.delete(id);
      }
    }
    time = next;
  }
  // Waiting demand uses the final effective duration; started jobs retain their start-time plan.
  const finalQueues = new Map(staffing.queues.map((q) => [q.entity_id, q]));
  for (const job of jobs)
    if (job.remaining === null) {
      const duration = finalQueues.get(job.queueId)?.data.slot_duration;
      if (!duration || duration <= 0) return unknown('duration_unknown');
      job.remaining = duration;
    }
  const scoped = jobs.filter((j) => !queueId || j.queueId === queueId);
  return {
    unknown: false,
    capacityMinutes,
    backlogMinutes: scoped.reduce((n, j) => n + j.remaining!, 0),
    assignments: [...knownAssignments.values()]
      .filter((a) => !queueId || !a.data.queueId || a.data.queueId === queueId)
      .map((a) => ({
        id: a.entity_id,
        serviceMinutes: used.get(a.entity_id) ?? 0,
        backlogMinutes: scoped
          .filter((j) => j.assignmentId === a.entity_id)
          .reduce((n, j) => n + j.remaining!, 0),
      })),
  };
}
function isWorking(data: Config['data'], at: number) {
  return queueIsWorking({ ...data, timezone: data.timezone ?? 'UTC' }, at) ?? true;
}
export function assignmentColor(id: string) {
  const palette = [
    '#2563eb',
    '#e87922',
    '#8b5cf6',
    '#08916b',
    '#db2777',
    '#0891b2',
    '#a16207',
    '#4f46e5',
    '#b91c1c',
    '#475569',
  ];
  let hash = 0;
  for (const c of id) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length];
}
