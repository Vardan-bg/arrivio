import {
  queueClosingTime,
  queueOpeningTime,
  queueIsWorking,
  type WorkingHours,
} from './operations-time';
import {
  durationEstimator,
  type DurationAssumption,
  type DurationEvidence,
} from './operations-duration';
export {
  durationEstimator,
  slotDurationReference,
  type DurationAssumption,
  type DurationEvidence,
} from './operations-duration';
export {
  queueClosingTime,
  queueOpeningTime,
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
/** Past-day APIs cap the last observable instant at dayEnd-1ms. Aggregation may
 * still use the exclusive dayEnd boundary; a replay cursor may not step past now. */
export function operationsRecordedEnd(model: OperationsTimeline) {
  return model.date &&
    model.today &&
    model.date < model.today &&
    ms(model.now) === ms(model.dayEnd) - 1
    ? ms(model.dayEnd)
    : Math.min(ms(model.now), ms(model.dayEnd));
}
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
/** Interval-overlapping membership permits a hypothetical allocation, not proof
 * that the operator is trained for a newly added category. */
export function configurationAssignments(
  model: OperationsTimeline,
  operatorId: string,
  from: number,
  to: number,
) {
  const intersects = (...rows: { effective_from: string; effective_to: string | null }[]) =>
    Math.max(from, ...rows.map((r) => ms(r.effective_from))) <
    Math.min(to, ...rows.map((r) => (r.effective_to ? ms(r.effective_to) : Infinity)));
  const assignments = model.config.filter(
    (c) => c.kind === 'assignment' && !c.data.archived_at && intersects(c),
  );
  return [
    ...new Set(
      assignments
        .filter(
          (a) =>
            model.eligibility.some(
              (e) =>
                e.operator_id === operatorId && e.assignment_id === a.entity_id && intersects(a, e),
            ) ||
            model.config.some(
              (m) =>
                m.kind === 'membership' &&
                m.data.operator_id === operatorId &&
                m.data.status === 'active' &&
                (!a.data.queueId || m.data.queueId === a.data.queueId) &&
                intersects(a, m),
            ),
        )
        .map((a) => a.entity_id),
    ),
  ];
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
  // A terminal ticket cannot still be attended, even if a legacy session lacks
  // its end timestamp. Keep that record unresolved; never invent a finish time.
  const closed = new Set(
    allTickets
      .filter((ticket) => !activeStatuses.has(ticket.status))
      .map((ticket) => ticket.ticket_id),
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
    to > operationsRecordedEnd(model) ||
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
  const ending = snapshot(model, Math.min(to, ms(model.now)))!;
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
    operators: operators.filter(
      (op) =>
        !queueId ||
        sessions.some((s) => s.operator_id === op.id) ||
        participants.has(op.id) ||
        model.config.some(
          (c) =>
            c.kind === 'membership' &&
            c.data.operator_id === op.id &&
            c.data.queueId === queueId &&
            ms(c.effective_from) < to &&
            (!c.effective_to || ms(c.effective_to) > from),
        ) ||
        model.eligibility.some(
          (e) =>
            e.operator_id === op.id &&
            ms(e.effective_from) < to &&
            (!e.effective_to || ms(e.effective_to) > from) &&
            model.config.some(
              (c) =>
                c.kind === 'assignment' &&
                c.entity_id === e.assignment_id &&
                (!c.data.queueId || c.data.queueId === queueId),
            ),
        ),
    ),
  };
}
export type StaffOverride = {
  operatorId: string;
  assignmentIds: string[];
  /** Replace this queue's links while keeping recorded links to other queues. */
  queueId?: string;
  /** Omit for assignment-only scenarios: recorded shifts and pauses remain authoritative. */
  available?: boolean;
  from?: number;
  to?: number;
};
export type SimulationMetrics = {
  waiting: number;
  completed: number;
  cancelled: number;
  noShow: number;
  expired: number;
  inService: number;
  maxDelayMinutes: number;
  waitingTicketMinutes: number;
};
export type SimulationComparison = SimulationMetrics & {
  trace: { at: number; waiting: number; assignments: Record<string, number> }[];
  impacts: (SimulationMetrics & { assignmentId: string | null; queueId: string })[];
};
export type SimulationResult = {
  durationEvidence?: DurationEvidence[];
  accounting?: {
    tickets: number;
    starts: number;
    completed: number;
    waiting: number;
    inService: number;
    withdrawn: number;
    pendingOutcome: number;
    serviceMinutes: number;
    operatorBusyMinutes: number;
    finishOutsideAvailabilityMinutes: number;
    backupLossMinutes: number;
    uncoveredMinutes: number;
  };
  operatorLoads?: { operatorId: string; busy: number; available: number }[];
  workload?: { minimum: number | null; maximum: number | null; spread: number | null };
  comparison?: SimulationComparison;
  unknown: boolean;
  backlogMinutes: number | null;
  capacityMinutes: number | null;
  assignments: { id: string; serviceMinutes: number; backlogMinutes: number }[];
  reason?:
    | 'duration_unknown'
    | 'ongoing_unknown'
    | 'scenario_limit'
    | 'demand_unknown'
    | 'history_unknown'
    | 'ineligible_operator';
};
/** Keep the connected staffing pool, rather than every unrelated queue in the org.
 * Membership edges include operators a scenario may hypothetically allocate.
 * An unrelated service overrun must not make this queue's estimates unknown. */
function simulationScope(model: OperationsTimeline, at: number, end: number, queueId?: string) {
  if (!queueId) return model;
  const overlaps = (from: string, to: string | null) => ms(from) < end && (!to || ms(to) > at);
  const config = model.config.filter((c) => overlaps(c.effective_from, c.effective_to));
  const queues = new Set([queueId]),
    operators = new Set<string>();
  const allQueues = config.filter((c) => c.kind === 'queue').map((c) => c.entity_id);
  const assignmentQueues = new Map<string, Set<string>>();
  for (const c of config.filter((c) => c.kind === 'assignment')) {
    const ids = assignmentQueues.get(c.entity_id) ?? new Set<string>();
    for (const id of c.data.queueId ? [c.data.queueId] : allQueues) ids.add(id);
    assignmentQueues.set(c.entity_id, ids);
  }
  const links = config
    .filter((c) => c.kind === 'membership' && c.data.operator_id && c.data.status === 'active')
    .map((c) => ({
      operator: c.data.operator_id!,
      queues: c.data.queueId ? [c.data.queueId] : allQueues,
    }));
  for (const e of model.eligibility.filter((e) => overlaps(e.effective_from, e.effective_to)))
    links.push({
      operator: e.operator_id,
      queues: [...(assignmentQueues.get(e.assignment_id) ?? [])],
    });
  for (const s of model.sessions.filter((s) => s.operator_id && overlaps(s.started_at, s.ended_at)))
    links.push({ operator: s.operator_id!, queues: [s.queue_id] });
  let changed = true;
  while (changed) {
    changed = false;
    for (const link of links) {
      if (!operators.has(link.operator) && !link.queues.some((q) => queues.has(q))) continue;
      if (!operators.has(link.operator)) {
        operators.add(link.operator);
        changed = true;
      }
      for (const q of link.queues)
        if (!queues.has(q)) {
          queues.add(q);
          changed = true;
        }
    }
  }
  const shifts = model.shifts.filter((s) => operators.has(s.operator_id));
  const shiftIds = new Set(shifts.map((s) => s.id));
  return {
    ...model,
    config: model.config.filter((c) =>
      c.kind === 'queue' ? queues.has(c.entity_id) : !c.data.queueId || queues.has(c.data.queueId),
    ),
    operators: model.operators.filter((o) => operators.has(o.id)),
    eligibility: model.eligibility.filter((e) => operators.has(e.operator_id)),
    shifts,
    availability: model.availability.filter((a) => shiftIds.has(a.shift_id)),
    events: model.events.filter((e) => queues.has(e.queue_id)),
    sessions: model.sessions.filter((s) => queues.has(s.queue_id)),
  };
}
/** Deterministic event-driven estimate. Recorded staffing changes are used through
 * model.now; beyond it the last observed staffing continues. No invented arrivals. */
export function simulate(
  model: OperationsTimeline,
  at: number,
  end: number,
  overrides: StaffOverride[] = [],
  queueId?: string,
  options: {
    recordedArrivals?: boolean;
    remainingServiceMinutes?: number;
    durationAssumption?: DurationAssumption;
    durationEstimates?: ReturnType<typeof durationEstimator>;
    /** Retrospective comparisons may learn from completed services through End.
     * Live/predictive callers retain their Start cutoff and planned-duration floor. */
    retrospective?: boolean;
    /** Whole-range category allocations; historical membership still bounds eligibility. */
    configuration?: boolean;
  } = {},
): SimulationResult | null {
  model = simulationScope(model, at, end, queueId);
  const base = snapshot(model, at);
  if (!base || !Number.isFinite(end) || end <= at || end > ms(model.dayEnd)) return null;
  const unknown = (reason: SimulationResult['reason']): SimulationResult => ({
    unknown: true,
    reason,
    backlogMinutes: null,
    capacityMinutes: null,
    assignments: [],
  });
  // A selected interval must never bridge an unrecorded configuration gap.
  if (queueHistoryCoverage(model, at, Math.min(end, ms(model.now)), queueId) !== 'complete')
    return unknown('history_unknown');
  for (const id of new Set(
    model.config.filter((c) => c.kind === 'queue').map((c) => c.entity_id),
  )) {
    const first = Math.min(
      ...model.config
        .filter((c) => c.kind === 'queue' && c.entity_id === id)
        .map((c) => ms(c.effective_from)),
    );
    const left = Math.max(at, first),
      right = Math.min(end, ms(model.now));
    if (right > left && queueHistoryCoverage(model, left, right, id) !== 'complete')
      return unknown('history_unknown');
  }
  if (
    base.tickets.some((ticket) => ticket.service_end_unknown) ||
    base.operators.some((op) => op.unresolvedServices.length)
  )
    return unknown('ongoing_unknown');
  if (base.demand.unknown.length) return unknown('demand_unknown');
  const mode = options.durationAssumption ?? 'adaptive';
  const durationCutoff = options.retrospective ? Math.min(end, ms(model.now)) : at;
  const durations =
    options.durationEstimates?.cutoff === durationCutoff &&
    options.durationEstimates.mode === mode &&
    options.durationEstimates.retrospective === !!options.retrospective
      ? options.durationEstimates
      : durationEstimator(model, durationCutoff, mode, { retrospective: options.retrospective });
  for (const o of overrides) {
    const op = staffingAt(model, Math.min(o.from ?? at, ms(model.now))).operators.find(
      (p) => p.id === o.operatorId,
    );
    // A malformed override (unknown operator, non-finite bound, category the
    // operator cannot serve) is a scenario the model cannot evaluate — reported
    // as unknown, never thrown: the what-if view calls simulate during render.
    if (
      !op ||
      (!options.configuration &&
        o.assignmentIds.some(
          (id) => !op.assignableAssignments.includes(id) && !op.assignments.includes(id),
        )) ||
      (o.from !== undefined && !Number.isFinite(o.from)) ||
      (o.to !== undefined && !Number.isFinite(o.to))
    )
      return unknown('ineligible_operator');
    if (
      options.configuration &&
      o.assignmentIds.some(
        (id) => !configurationAssignments(model, o.operatorId, at, end).includes(id),
      )
    )
      return unknown('ineligible_operator');
  }
  type Job = {
    id: string;
    queueId: string;
    assignmentId: string | null;
    arrival: number;
    order: number;
    sequence: string;
    created: number;
    remaining: number | null;
    participants: string[];
    actual: boolean;
    readyAt: number;
    startedAt?: number;
    completedAt?: number;
    cancelledAt?: number;
    withdrawn: boolean;
    withdrawalOutcome?: string;
    waited: number;
  };
  const firstObserved = new Map<string, number>();
  for (const e of model.events)
    if (ms(e.at) <= at)
      firstObserved.set(
        e.ticket_id,
        Math.min(firstObserved.get(e.ticket_id) ?? Infinity, ms(e.at)),
      );
  const demand: TicketEvent[] = [...base.tickets];
  if (options.recordedArrivals) {
    const seen = new Set(demand.map((t) => t.ticket_id));
    for (const e of [...model.events].sort((a, b) => ms(a.at) - ms(b.at) || a.id - b.id)) {
      if (seen.has(e.ticket_id) || ms(e.at) <= at || ms(e.at) >= Math.min(end, ms(model.now) + 1))
        continue;
      seen.add(e.ticket_id);
      // A first observation already serving/terminal is not a reliable arrival.
      if (!['waiting', 'called'].includes(e.status)) return unknown('demand_unknown');
      demand.push(e);
      firstObserved.set(e.ticket_id, ms(e.at));
    }
  }
  const withdrawals = new Map<string, number>();
  const withdrawalOutcomes = new Map<string, string>();
  if (options.recordedArrivals)
    for (const e of model.events) {
      if (
        !['cancelled', 'no_show'].includes(e.status) ||
        ms(e.at) <= at ||
        ms(e.at) > end ||
        ms(e.at) > ms(model.now)
      )
        continue;
      if (ms(e.at) < (withdrawals.get(e.ticket_id) ?? Infinity)) {
        withdrawals.set(e.ticket_id, ms(e.at));
        withdrawalOutcomes.set(
          e.ticket_id,
          e.status === 'no_show' ? 'no_show' : e.reason === 'expired' ? 'expired' : 'cancelled',
        );
      }
    }
  const jobs: Job[] = demand
    .filter((t) => activeStatuses.has(t.status))
    .map((t) => {
      const arrival =
        t.status === 'in_progress'
          ? at
          : Math.max(
              at,
              firstObserved.get(t.ticket_id) ?? at,
              t.slot_start ? ms(t.slot_start) : at,
            );
      return {
        id: t.ticket_id,
        queueId: t.queue_id,
        assignmentId: t.assignment_id,
        arrival,
        order: t.slot_start ? ms(t.slot_start) : (firstObserved.get(t.ticket_id) ?? at),
        created: t.ticket_created_at
          ? ms(t.ticket_created_at)
          : (firstObserved.get(t.ticket_id) ?? at),
        sequence: t.ticket_number ?? '',
        remaining: null,
        participants: [],
        actual: t.status === 'in_progress',
        readyAt: t.slot_start ? ms(t.slot_start) : (firstObserved.get(t.ticket_id) ?? at),
        startedAt: t.status === 'in_progress' ? at : undefined,
        cancelledAt: withdrawals.get(t.ticket_id),
        withdrawn: false,
        withdrawalOutcome: withdrawalOutcomes.get(t.ticket_id),
        waited: 0,
      };
    })
    .filter((j) => j.arrival < end)
    .sort(
      (a, b) =>
        a.arrival - b.arrival ||
        a.order - b.order ||
        a.created - b.created ||
        a.sequence.localeCompare(b.sequence, 'en', { numeric: true }) ||
        (a.assignmentId ?? '').localeCompare(b.assignmentId ?? ''),
    );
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
    // A retrospective interval can know the complete remaining work of an existing
    // service. Only use it when participants and service coverage are continuous.
    const completed =
      options.retrospective &&
      model.events.find(
        (e) =>
          e.ticket_id === job.id &&
          ['completed', 'cancelled', 'no_show'].includes(e.status) &&
          ms(e.at) > at &&
          ms(e.at) <= Math.min(end, ms(model.now)),
      );
    const futureSessions = completed
      ? model.sessions.filter((s) => s.ticket_id === job.id && ms(s.started_at) < ms(completed.at))
      : [];
    const participants = new Set(active.map((s) => s.operator_id));
    const measuredRemaining =
      completed &&
      futureSessions.length &&
      futureSessions.every(
        (s) =>
          s.ended_at &&
          ms(s.ended_at) <= ms(completed.at) &&
          s.start_known !== false &&
          participants.has(s.operator_id),
      ) &&
      Math.abs(
        unionMinutes(futureSessions, ms(ticket.service_start!), ms(completed.at)) -
          (ms(completed.at) - ms(ticket.service_start!)) / 60000,
      ) < 1e-6
        ? unionMinutes(futureSessions, at, ms(completed.at))
        : undefined;
    // Explicit legacy assumptions affect both comparison runs, never actual history.
    job.remaining =
      measuredRemaining ??
      options.remainingServiceMinutes ??
      durations.remaining(
        job.queueId,
        job.assignmentId,
        planned,
        unionMinutes(sessions, -Infinity, at),
      );
    if (job.remaining === null || !Number.isFinite(job.remaining) || job.remaining <= 0)
      return unknown('ongoing_unknown');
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
  for (const job of jobs) {
    add(job.arrival);
    if (job.cancelledAt !== undefined) add(job.cancelledAt);
  }
  // Only schedule transitions matter. Minute-by-ticket scans are unnecessary.
  for (const c of model.config.filter(
    (c) => c.kind === 'queue' && c.data.working_hours && Object.keys(c.data.working_hours).length,
  )) {
    const data = { ...c.data, timezone: c.data.timezone ?? model.timezone };
    for (const anchor of [
      at,
      end - 1,
      ...Array.from({ length: Math.ceil((end - at) / 43200000) }, (_, i) => at + i * 43200000),
    ]) {
      const opening = queueOpeningTime(data, anchor),
        closing = queueClosingTime(data, anchor);
      if (opening != null) add(opening);
      if (closing != null) add(closing);
    }
  }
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
  // Tickets from different categories share a ready-time priority. Equal booked
  // times are interleaved, never drained alphabetically by category ticket prefix.
  const dispatched = new Map<string, number>();
  const mixKey = (job: Job) => JSON.stringify([job.order, job.assignmentId]);
  // Canonical staffing schedules resolve non-equivalent workers; interchangeable
  // workers have identical keys. Database identity and profile names never rank staff.
  const workerKeys = new Map(
    model.operators.map((op) => [
      op.id,
      JSON.stringify([
        overrides
          .filter((o) => o.operatorId === op.id)
          .map((o) => [
            [...o.assignmentIds].sort(),
            o.available,
            o.from ?? at,
            o.to ?? end,
            o.queueId,
          ])
          .sort(),
        model.eligibility
          .filter((e) => e.operator_id === op.id)
          .map((e) => [e.assignment_id, e.effective_from, e.effective_to])
          .sort(),
        model.shifts
          .filter((s) => s.operator_id === op.id)
          .map((s) => [
            s.started_at,
            s.ended_at,
            model.availability
              .filter((a) => a.shift_id === s.id)
              .map((a) => [a.started_at, a.ended_at])
              .sort(),
          ])
          .sort(),
      ]),
    ]),
  );
  let serviceMinutes = 0,
    operatorBusyMinutes = 0,
    finishOutsideAvailabilityMinutes = 0,
    backupLossMinutes = 0,
    uncoveredMinutes = 0;
  const loads = new Map(model.operators.map((o) => [o.id, { busy: 0, available: 0 }]));
  const trace: SimulationComparison['trace'] = [];
  const record = (time: number) => {
    const assignments: Record<string, number> = {};
    let waiting = 0;
    for (const j of jobs) {
      if (++work > 2000000) return false;
      if (
        j.arrival <= time &&
        j.remaining !== 0 &&
        !running.has(j.id) &&
        (!queueId || j.queueId === queueId)
      ) {
        waiting++;
        const key = j.assignmentId ?? '';
        assignments[key] = (assignments[key] ?? 0) + 1;
      }
    }
    const last = trace.at(-1);
    if (
      !last ||
      last.waiting !== waiting ||
      JSON.stringify(last.assignments) !== JSON.stringify(assignments) ||
      time === end
    )
      trace.push({ at: time, waiting, assignments });
    return trace.length <= 10000;
  };
  while (time < end) {
    // Fixed recorded withdrawals are an explicit scenario assumption, not simulated success.
    for (const job of jobs)
      if (
        job.cancelledAt !== undefined &&
        job.cancelledAt <= time &&
        job.completedAt === undefined
      ) {
        job.withdrawn = true;
        job.remaining = 0;
        job.participants = [];
        running.delete(job.id);
      }
    if (!record(time)) return unknown('scenario_limit');
    if (actualChanges.has(time)) staffing = staffingAt(model, Math.min(time, ms(model.now)));
    const queues = new Map(staffing.queues.map((q) => [q.entity_id, q]));
    const assignments = staffing.assignments.filter(
      (a) =>
        !a.data.archived_at && !staffing.assignments.some((c) => c.data.parent_id === a.entity_id),
    );
    for (const a of assignments) knownAssignments.set(a.entity_id, a);
    // Time/configuration cannot change inside this event step. Intl-based working
    // hours checks once per queue avoid repeating them for every job and worker.
    const openQueues = new Set(
      staffing.queues
        .filter((q) => q.data.status === 'active' && isWorking(q.data, time))
        .map((q) => q.entity_id),
    );
    const open = (queueId: string) => openQueues.has(queueId);
    const workers = staffing.operators
      .map((op) => {
        const o = overrides.find(
          (o) => o.operatorId === op.id && time >= (o.from ?? at) && time < (o.to ?? end),
        );
        const otherAssignments = o?.queueId
          ? op.assignments.filter(
              (id) => assignments.find((a) => a.entity_id === id)?.data.queueId !== o.queueId,
            )
          : [];
        const allowed = [
          ...new Set([...(o?.assignmentIds ?? op.assignments), ...otherAssignments]),
        ].filter(
          (id) =>
            (o ? op.assignableAssignments : op.assignments).includes(id) &&
            assignments.some((a) => a.entity_id === id),
        );
        return {
          id: op.id,
          available: o?.available ?? op.available,
          allowed,
          actualAvailable: op.available,
          actualAllowed: op.assignments,
        };
      })
      .sort(
        (a, b) =>
          a.allowed.length - b.allowed.length ||
          workerKeys.get(a.id)!.localeCompare(workerKeys.get(b.id)!),
      );
    const workerById = new Map(workers.map((w) => [w.id, w]));
    for (const job of running.values()) {
      const ready = job.participants.every((id) => {
        const w = workerById.get(id);
        return (
          !job.actual ||
          time !== at ||
          (w?.actualAvailable && w.actualAllowed.includes(job.assignmentId ?? ''))
        );
      });
      if (!ready) {
        if (job.actual) return unknown('ongoing_unknown'); // No invented transfer of real work.
        return unknown('ongoing_unknown');
      }
    }
    const busy = new Set([...running.values()].flatMap((j) => j.participants));
    if ([...running.values()].reduce((n, j) => n + j.participants.length, 0) !== busy.size)
      return unknown('ongoing_unknown'); // One person cannot participate in overlapping tickets.
    const idle = workers.filter((w) => w.available && !busy.has(w.id));
    const pending: Job[] = [];
    for (const [assignment, rows] of byAssignment) {
      if (!idle.some((w) => w.allowed.includes(assignment ?? ''))) continue;
      let head = heads.get(assignment) ?? 0;
      while (head < rows.length && rows[head].remaining === 0) head++;
      heads.set(assignment, head);
      let count = 0;
      for (let i = head; i < rows.length; i++) {
        if (++work > 2000000) return unknown('scenario_limit');
        const j = rows[i];
        if (j.arrival > time) break;
        if (j.remaining === 0 || running.has(j.id) || !open(j.queueId)) continue;
        pending.push(j);
        if (++count >= idle.length) break;
      }
    }
    const mixRank = new Map<Job, number>();
    const pendingCounts = new Map<string, number>();
    for (const job of pending) {
      const key = mixKey(job),
        count = pendingCounts.get(key) ?? 0;
      mixRank.set(job, (dispatched.get(key) ?? 0) + count);
      pendingCounts.set(key, count + 1);
    }
    pending.sort(
      (a, b) =>
        a.order - b.order ||
        mixRank.get(a)! - mixRank.get(b)! ||
        a.created - b.created ||
        a.sequence.localeCompare(b.sequence, 'en', { numeric: true }) ||
        (a.assignmentId ?? '').localeCompare(b.assignmentId ?? ''),
    );
    // FIFO-priority bipartite matching avoids a flexible worker taking the only
    // ticket another worker can serve. Augmentation never drops an earlier ticket.
    const matched = new Map<string, Job>();
    const place = (job: Job, seen: Set<string>): boolean => {
      for (const w of idle) {
        if (++work > 2000000) return false;
        if (seen.has(w.id) || !w.allowed.includes(job.assignmentId ?? '')) continue;
        seen.add(w.id);
        const previous = matched.get(w.id);
        if (!previous || place(previous, seen)) {
          matched.set(w.id, job);
          return true;
        }
      }
      return false;
    };
    for (const job of pending) {
      place(job, new Set());
      if (work > 2000000) return unknown('scenario_limit');
      if (matched.size === idle.length) break;
    }
    for (const [operatorId, chosen] of matched) {
      if (chosen.remaining === null) {
        const duration = queues.get(chosen.queueId)?.data.slot_duration;
        if (!duration || duration <= 0) return unknown('duration_unknown');
        chosen.remaining = durations.estimate(chosen.queueId, chosen.assignmentId, duration);
      }
      chosen.startedAt ??= time;
      dispatched.set(mixKey(chosen), (dispatched.get(mixKey(chosen)) ?? 0) + 1);
      chosen.participants = [operatorId];
      running.set(chosen.id, chosen);
      busy.add(operatorId);
    }
    if (!record(time)) return unknown('scenario_limit');
    while (nextBoundary < boundaries.length && boundaries[nextBoundary] <= time) nextBoundary++;
    let next = boundaries[nextBoundary] ?? end;
    for (const job of running.values()) next = Math.min(next, time + job.remaining! * 60000);
    if (next <= time) return unknown('scenario_limit');
    const minutes = (next - time) / 60000;
    for (const assignment of assignments.filter(
      (a) =>
        (!queueId || !a.data.queueId || a.data.queueId === queueId) &&
        (a.data.queueId ? open(a.data.queueId) : staffing.queues.some((q) => open(q.entity_id))),
    )) {
      const original = workers.filter(
        (w) => w.actualAvailable && w.actualAllowed.includes(assignment.entity_id),
      ).length;
      const hypothetical = workers.filter(
        (w) => w.available && w.allowed.includes(assignment.entity_id),
      ).length;
      if (hypothetical < Math.min(2, original)) backupLossMinutes += minutes;
      if (
        original > 0 &&
        hypothetical === 0 &&
        jobs.some(
          (j) => j.assignmentId === assignment.entity_id && j.arrival <= time && j.remaining !== 0,
        )
      )
        uncoveredMinutes += minutes;
    }
    for (const j of jobs)
      if (j.arrival <= time && j.remaining !== 0 && !running.has(j.id)) j.waited += minutes;
    for (const worker of workers) {
      if (worker.available && staffing.queues.some((q) => open(q.entity_id)))
        loads.get(worker.id)!.available += minutes;
      if (busy.has(worker.id) && !worker.available) finishOutsideAvailabilityMinutes += minutes;
      if (
        busy.has(worker.id) ||
        (worker.available &&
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
      serviceMinutes += consumed;
      operatorBusyMinutes += consumed * job.participants.length;
      for (const id of job.participants) loads.get(id)!.busy += consumed;
      job.remaining = Math.max(0, job.remaining! - consumed);
      if (job.assignmentId)
        used.set(job.assignmentId, (used.get(job.assignmentId) ?? 0) + consumed);
      if (job.remaining < 1e-8) {
        job.remaining = 0;
        if (job.cancelledAt === undefined) job.completedAt = next;
        job.participants = [];
        running.delete(id);
      }
    }
    time = next;
  }
  for (const job of jobs)
    if (job.cancelledAt === end && job.completedAt === undefined) {
      job.withdrawn = true;
      job.remaining = 0;
      running.delete(job.id);
    }
  if (!record(end)) return unknown('scenario_limit');
  // Waiting demand uses the final effective duration; started jobs retain their start-time plan.
  const finalQueues = new Map(staffing.queues.map((q) => [q.entity_id, q]));
  for (const job of jobs)
    if (job.remaining === null) {
      const duration = finalQueues.get(job.queueId)?.data.slot_duration;
      if (!duration || duration <= 0) return unknown('duration_unknown');
      job.remaining = durations.estimate(job.queueId, job.assignmentId, duration);
    }
  const scoped = jobs.filter((j) => !queueId || j.queueId === queueId);
  const metrics = (rows: Job[]): SimulationMetrics => ({
    waiting: rows.filter((j) => j.remaining !== 0 && !running.has(j.id)).length,
    completed: rows.filter((j) => j.completedAt !== undefined).length,
    cancelled: rows.filter((j) => j.withdrawn && j.withdrawalOutcome === 'cancelled').length,
    noShow: rows.filter((j) => j.withdrawn && j.withdrawalOutcome === 'no_show').length,
    expired: rows.filter((j) => j.withdrawn && j.withdrawalOutcome === 'expired').length,
    inService: rows.filter((j) => running.has(j.id)).length,
    // Includes unfinished waiting: this is an observed lower bound at End, not a predicted clearing time.
    maxDelayMinutes: Math.max(
      0,
      ...rows
        .filter((j) => !j.actual)
        .map((j) =>
          Math.max(0, ((j.startedAt ?? Math.min(j.cancelledAt ?? end, end)) - j.readyAt) / 60000),
        ),
    ),
    waitingTicketMinutes: rows.reduce((n, j) => n + j.waited, 0),
  });
  const groups = new Map<string, Job[]>();
  for (const j of jobs) {
    const key = j.queueId + ':' + j.assignmentId;
    const rows = groups.get(key) ?? [];
    rows.push(j);
    groups.set(key, rows);
  }
  // Sorted ratios keep aggregate workload independent of operator ID/input order.
  const ratios = [...loads.values()]
    .filter((r) => r.available > 0)
    .map((r) => r.busy / r.available)
    .sort((a, b) => a - b);
  const minimum = ratios[0] ?? null,
    maximum = ratios.at(-1) ?? null;
  return {
    workload: {
      // Ratios are aggregate estimates; identified rows are only needed by the
      // configuration search, keeping legacy/predictive result shapes stable.
      minimum,
      maximum,
      spread: minimum === null || maximum === null ? null : maximum - minimum,
    },
    ...(options.configuration
      ? { operatorLoads: [...loads].map(([operatorId, load]) => ({ operatorId, ...load })) }
      : {}),
    durationEvidence: [
      ...new Map(
        jobs.map((j) => [
          JSON.stringify([j.queueId, j.assignmentId]),
          durations.evidence(j.queueId, j.assignmentId),
        ]),
      ).values(),
    ],
    accounting: {
      tickets: jobs.length,
      starts: jobs.filter((j) => j.startedAt !== undefined).length,
      completed: jobs.filter((j) => j.completedAt !== undefined).length,
      waiting: jobs.filter((j) => j.remaining !== 0 && !running.has(j.id)).length,
      inService: running.size,
      withdrawn: jobs.filter((j) => j.withdrawn).length,
      pendingOutcome: jobs.filter(
        (j) => j.remaining === 0 && !j.withdrawn && j.completedAt === undefined,
      ).length,
      serviceMinutes,
      operatorBusyMinutes,
      finishOutsideAvailabilityMinutes,
      backupLossMinutes,
      uncoveredMinutes,
    },
    comparison: {
      ...metrics(scoped),
      trace,
      impacts: [...groups.values()].map((rows) => ({
        ...metrics(rows),
        queueId: rows[0].queueId,
        assignmentId: rows[0].assignmentId,
      })),
    },
    unknown: false,
    capacityMinutes,
    backlogMinutes: scoped.reduce((n, j) => n + (j.remaining ?? 0), 0),
    assignments: [...knownAssignments.values()]
      .filter((a) => !queueId || !a.data.queueId || a.data.queueId === queueId)
      .map((a) => ({
        id: a.entity_id,
        serviceMinutes: used.get(a.entity_id) ?? 0,
        backlogMinutes: scoped
          .filter((j) => j.assignmentId === a.entity_id)
          .reduce((n, j) => n + (j.remaining ?? 0), 0),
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
