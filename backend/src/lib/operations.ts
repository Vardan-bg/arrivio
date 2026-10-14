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
    working_hours?: Record<string, { start?: string; end?: string }>;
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
  config: Config[];
  eligibility: Eligibility[];
  shifts: Shift[];
  availability: Availability[];
  events: TicketEvent[];
  sessions: Session[];
  operators: { id: string; name: string }[];
};
export const activeStatuses = new Set(['waiting', 'called', 'in_progress']);
export const ms = (t: string) => new Date(t).getTime();
export const effective = (start: string, end: string | null, at: number) =>
  ms(start) <= at && (end === null || at < ms(end));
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
export function snapshot(model: OperationsTimeline, at: number, queueId?: string) {
  if (!Number.isFinite(at) || at < ms(model.coverageStart) || at > ms(model.now)) return null;
  const config = model.config.filter((c) => effective(c.effective_from, c.effective_to, at));
  const queues = config.filter((c) => c.kind === 'queue' && (!queueId || c.entity_id === queueId));
  const assignments = config.filter(
    (c) => c.kind === 'assignment' && (!queueId || !c.data.queueId || c.data.queueId === queueId),
  );
  const latest = new Map<string, TicketEvent>();
  for (const e of [...model.events].sort((a, b) => ms(a.at) - ms(b.at) || a.id - b.id)) {
    if (ms(e.at) <= at && (!queueId || e.queue_id === queueId)) latest.set(e.ticket_id, e);
  }
  const tickets = [...latest.values()];
  const eligibility = model.eligibility.filter((e) =>
    effective(e.effective_from, e.effective_to, at),
  );
  const shifts = model.shifts.filter((s) => effective(s.started_at, s.ended_at, at));
  const operators = model.operators.map((o) => ({
    ...o,
    assignments: eligibility.filter((e) => e.operator_id === o.id).map((e) => e.assignment_id),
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
  return { queues, assignments, tickets, operators, eligibility };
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
    exposed.add(e.ticket_id);
    if (!e.baseline && e.status !== last.get(e.ticket_id) && !activeStatuses.has(e.status))
      outcomes.set(e.ticket_id, e);
    last.set(e.ticket_id, e.status);
  }
  const terminal = [...outcomes.values()];
  const cancelled = terminal.filter((t) => t.status === 'cancelled' && t.reason !== 'expired');
  const completed = terminal.filter((t) => t.status === 'completed');
  const sessions = model.sessions.filter(
    (s) => (!queueId || s.queue_id === queueId) && overlap(s.started_at, s.ended_at, from, to) > 0,
  );
  const byTicket = new Map<string, Session[]>();
  for (const s of sessions) byTicket.set(s.ticket_id, [...(byTicket.get(s.ticket_id) ?? []), s]);
  // Elapsed request minutes are unioned across participants. Staff minutes remain separate.
  const serviceMinutes = [...byTicket.values()].reduce((n, s) => n + unionMinutes(s, from, to), 0);
  // Full request duration is not the last redirect segment or a bucket's clipped time.
  // The day payload may lack earlier segments; require evidence of the actual start.
  const finished = terminal
    .filter((e) => e.status === 'completed' || e.status === 'cancelled')
    .map((e) => ({
      event: e,
      sessions: model.sessions.filter(
        (s) => s.ticket_id === e.ticket_id && (!queueId || s.queue_id === queueId),
      ),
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
    )
    .map(({ sessions: ss }) => ss);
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
      serviceMinutes: [...tickets.values()].reduce((n, ss) => n + unionMinutes(ss, from, to), 0),
    };
  });
  const operators = model.operators.map((o) => {
    const ss = sessions.filter((s) => s.operator_id === o.id);
    const observed = ss.length > 0;
    return {
      ...o,
      busyMinutes: observed ? unionMinutes(ss, from, to) : null,
      completedParticipations: observed
        ? new Set(
            ss
              .filter(
                (s) =>
                  s.outcome === 'completed' &&
                  s.ended_at &&
                  ms(s.ended_at) >= from &&
                  ms(s.ended_at) < to,
              )
              .map((s) => s.ticket_id),
          ).size
        : null,
      assignments: assignments.map((a) => ({
        id: a.id,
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
export type StaffOverride = { operatorId: string; assignmentIds: string[]; available: boolean };
export type SimulationResult = {
  unknown: boolean;
  backlogMinutes: number | null;
  capacityMinutes: number | null;
  assignments: { id: string; serviceMinutes: number; backlogMinutes: number }[];
  reason?: 'duration_unknown' | 'ongoing_unknown' | 'scenario_limit';
};
/** Forecast assumptions: no invented arrivals; one-minute deterministic service quantum. */
export function simulate(
  model: OperationsTimeline,
  at: number,
  end: number,
  overrides: StaffOverride[] = [],
  queueId?: string,
): SimulationResult | null {
  const base = snapshot(model, at); // Always org-wide: shared employees cannot be duplicated by queue selection.
  if (!base || !Number.isFinite(end) || end <= at || end > ms(model.dayEnd)) return null;
  for (const o of overrides) {
    const op = base.operators.find((p) => p.id === o.operatorId);
    if (!op || o.assignmentIds.some((id) => !op.assignments.includes(id)))
      throw new Error('ineligible_operator');
  }
  const assignments = base.assignments.filter(
    (a) => !a.data.archived_at && !base.assignments.some((c) => c.data.parent_id === a.entity_id),
  );
  const queueById = new Map(base.queues.map((q) => [q.entity_id, q]));
  const jobs = base.tickets
    .filter((t) => activeStatuses.has(t.status))
    .map((t) => {
      const q = queueById.get(t.queue_id),
        assignment = assignments.find((a) => a.entity_id === t.assignment_id);
      const duration = q?.data.slot_duration;
      return {
        id: t.ticket_id,
        queueId: t.queue_id,
        assignmentId: t.assignment_id,
        arrival: Math.max(at, t.slot_start ? ms(t.slot_start) : at),
        remaining: duration && duration > 0 ? duration : null,
        enabled: q?.data.status === 'active' && !!assignment,
      };
    })
    .sort((a, b) => a.arrival - b.arrival || a.id.localeCompare(b.id));
  // The preview must not restart or assume completion of an ongoing request.
  // Remaining-duration modeling is implemented in the next capacity-engine slice.
  if (base.tickets.some((t) => t.status === 'in_progress'))
    return {
      unknown: true,
      backlogMinutes: null,
      capacityMinutes: null,
      assignments: [],
      reason: 'ongoing_unknown',
    };
  if (jobs.some((j) => j.remaining === null))
    return {
      unknown: true,
      backlogMinutes: null,
      capacityMinutes: null,
      assignments: [],
      reason: 'duration_unknown',
    };
  // Bound the current minute-step preview's worst-case scans instead of freezing the UI.
  if (
    (jobs.length + assignments.length) * base.operators.length * Math.ceil((end - at) / 60000) >
    2000000
  )
    return {
      unknown: true,
      backlogMinutes: null,
      capacityMinutes: null,
      assignments: [],
      reason: 'scenario_limit',
    };
  const workers = base.operators.map((op) => {
    const override = overrides.find((o) => o.operatorId === op.id);
    return {
      id: op.id,
      assignments: override?.assignmentIds ?? op.assignments,
      available: override?.available ?? op.available,
      ticket: null as string | null,
    };
  });
  const capacityByAssignment = new Map<string, number>();
  let capacityMinutes = 0;
  for (let t = at; t < end; t += 60000) {
    const quantum = Math.min(60000, end - t) / 60000;
    for (const worker of workers) {
      if (!worker.available) continue;
      const eligible = assignments
        .filter((a) => worker.assignments.includes(a.entity_id))
        .filter((a) => {
          const q = a.data.queueId ? queueById.get(a.data.queueId) : undefined;
          return !q || (q.data.status === 'active' && isWorking(q.data, t));
        });
      if (!eligible.length) continue;
      capacityMinutes += quantum;
      const job =
        jobs.find((j) => j.id === worker.ticket && (j.remaining ?? 0) > 0) ??
        jobs.find(
          (j) =>
            j.enabled &&
            j.arrival <= t &&
            (j.remaining ?? 0) > 0 &&
            eligible.some((a) => a.entity_id === j.assignmentId) &&
            !workers.some((w) => w.id !== worker.id && w.ticket === j.id),
        );
      worker.ticket = job?.id ?? null;
      if (job && job.assignmentId) {
        const consumed = Math.min(job.remaining!, quantum);
        job.remaining! -= consumed;
        capacityByAssignment.set(
          job.assignmentId,
          (capacityByAssignment.get(job.assignmentId) ?? 0) + consumed,
        );
      }
    }
  }
  const scoped = jobs.filter((j) => !queueId || j.queueId === queueId);
  return {
    unknown: false as const,
    capacityMinutes,
    backlogMinutes: scoped.filter((j) => j.arrival < end).reduce((n, j) => n + j.remaining!, 0),
    assignments: assignments
      .filter((a) => !queueId || !a.data.queueId || a.data.queueId === queueId)
      .map((a) => ({
        id: a.entity_id,
        serviceMinutes: capacityByAssignment.get(a.entity_id) ?? 0,
        backlogMinutes: scoped
          .filter((j) => j.assignmentId === a.entity_id && j.arrival < end)
          .reduce((n, j) => n + j.remaining!, 0),
      })),
  };
}
function isWorking(data: Config['data'], at: number) {
  if (!data.working_hours || !Object.keys(data.working_hours).length) return true;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: data.timezone ?? 'UTC',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(at));
  const get = (name: string) => parts.find((p) => p.type === name)?.value ?? '';
  const hours = data.working_hours[get('weekday').toLowerCase()];
  if (!hours?.start || !hours.end) return false;
  const clock = get('hour') + ':' + get('minute');
  return hours.end >= hours.start
    ? clock >= hours.start && clock < hours.end
    : clock >= hours.start || clock < hours.end;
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
