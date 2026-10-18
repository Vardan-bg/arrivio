import {
  effective,
  effectiveTicketState,
  ms,
  type OperationsTimeline,
  type Session,
} from './operations';

export type PressurePoint = {
  at: number;
  /** Accumulated excess service, kept separate from ordinary activity. */
  slots: number | null;
  /** Recorded busy/idle signal, exponentially smoothed over half a planned slot.
   * 0..1 is visual activity, not utilization %, capacity or a performance score. */
  activity?: number | null;
};
export type OperatorPressure = { id: string; points: PressurePoint[] };

/** One normalized historical line for the recorded staff serving this queue.
 * Missing pressure for an active resource makes the aggregate unknown; it is
 * never averaged away or replaced by an invented zero. Clip only when drawing. */
export function overallOperatorPressure(
  model: OperationsTimeline,
  from: number,
  to: number,
  queueId?: string,
  source?: OperatorPressure[] | null,
): PressurePoint[] {
  const series = source ?? operatorPressure(model, from, to);
  if (!series) return [];
  const times = new Set<number>([from, to]);
  for (const row of series)
    for (const p of row.points) if (p.at >= from && p.at <= to) times.add(p.at);
  for (const row of [...model.config, ...model.eligibility]) {
    const a = ms(row.effective_from),
      b = row.effective_to ? ms(row.effective_to) : Infinity;
    if (a >= from && a <= to) times.add(a);
    if (b >= from && b <= to) times.add(b);
  }
  for (const row of [...model.shifts, ...model.availability]) {
    const a = ms(row.started_at),
      b = row.ended_at ? ms(row.ended_at) : Infinity;
    if (a >= from && a <= to) times.add(a);
    if (b >= from && b <= to) times.add(b);
  }
  const indexes = new Map<string, number>();
  return [...times]
    .sort((a, b) => a - b)
    .map((at) => {
      if (
        queueId &&
        !model.config.some(
          (c) =>
            c.kind === 'queue' &&
            c.entity_id === queueId &&
            effective(c.effective_from, c.effective_to, at),
        )
      )
        return { at, slots: null };
      const assignments = new Set(
        model.config
          .filter(
            (c) =>
              c.kind === 'assignment' &&
              (!queueId || c.data.queueId === queueId) &&
              !c.data.archived_at &&
              effective(c.effective_from, c.effective_to, at),
          )
          .map((c) => c.entity_id),
      );
      const active = series.filter(
        (row) =>
          model.shifts.some(
            (s) =>
              s.operator_id === row.id &&
              effective(s.started_at, s.ended_at, at) &&
              model.availability.some(
                (a) => a.shift_id === s.id && effective(a.started_at, a.ended_at, at),
              ),
          ) &&
          (!queueId ||
            model.sessions.some(
              (s) =>
                s.operator_id === row.id &&
                s.queue_id === queueId &&
                effective(s.started_at, s.ended_at, at),
            ) ||
            model.eligibility.some(
              (e) =>
                e.operator_id === row.id &&
                assignments.has(e.assignment_id) &&
                effective(e.effective_from, e.effective_to, at),
            )),
      );
      let total = 0,
        activity = 0,
        activityKnown = true,
        known = active.length > 0;
      for (const row of active) {
        let i = indexes.get(row.id) ?? -1;
        while (i + 1 < row.points.length && row.points[i + 1].at <= at) i++;
        indexes.set(row.id, i);
        const left = row.points[i],
          right = row.points[i + 1];
        if (!left || left.slots === null) {
          known = false;
          continue;
        }
        total +=
          right && right.slots !== null && right.at > left.at
            ? left.slots + ((right.slots - left.slots) * (at - left.at)) / (right.at - left.at)
            : left.slots;
        if (left.activity == null) activityKnown = false;
        else
          activity +=
            right && right.activity != null && right.at > left.at
              ? left.activity +
                ((right.activity - left.activity) * (at - left.at)) / (right.at - left.at)
              : left.activity;
      }
      return {
        at,
        slots: known ? total / active.length : null,
        activity: known && activityKnown ? activity / active.length : null,
      };
    });
}
type Job = {
  start: number;
  end: number;
  plan: number | null;
  known: boolean;
  recover: boolean;
  onTime: boolean;
  cutoff: number;
};

/** Accumulated excess service in planned-slot units, not a queue forecast or score.
 * Completed work adds (actual-planned)/planned; faster work absorbs earlier excess.
 * Known idle time absorbs excess at the last observed planned service rate.
 * An on-time finish clears the episode. No future completion is used before its time.
 * Unknown/off-shift periods break the line and start a new observation episode.
 * A separate causal busy/idle signal makes on-time work visible in the green band.
 * It does not alter excess-service calculations, statistics or scenario capacity.
 * The UI shares one 0–3+ scale, so extreme overruns cannot rescale another chart. */
export function operatorPressure(
  model: OperationsTimeline,
  from: number,
  to: number,
): OperatorPressure[] | null {
  const coverage = Math.max(ms(model.dayStart), ms(model.coverageStart));
  if (
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    from < coverage ||
    to < from ||
    to > ms(model.now)
  )
    return null;
  const events = new Map<string, typeof model.events>();
  for (const event of model.events) {
    if (ms(event.at) > to) continue;
    const rows = events.get(event.ticket_id) ?? [];
    rows.push(event);
    events.set(event.ticket_id, rows);
  }
  for (const rows of events.values()) rows.sort((a, b) => ms(a.at) - ms(b.at) || a.id - b.id);
  const groups = new Map<string, Map<string, Session[]>>();
  const identified = new Map<string, Session[]>();
  for (const session of model.sessions) {
    if (!session.operator_id || ms(session.started_at) > to) continue;
    const tickets = groups.get(session.operator_id) ?? new Map<string, Session[]>();
    const rows = tickets.get(session.ticket_id) ?? [];
    rows.push(session);
    tickets.set(session.ticket_id, rows);
    groups.set(session.operator_id, tickets);
    const participants = identified.get(session.ticket_id) ?? [];
    participants.push(session);
    identified.set(session.ticket_id, participants);
  }
  const unknownJobs = new Map<string, Job[]>();
  for (const [ticketId, history] of events) {
    for (let i = 0; i < history.length; i++) {
      const event = history[i];
      if (event.status !== 'in_progress') continue;
      const start = Math.max(coverage, ms(event.at)),
        end = i + 1 < history.length ? ms(history[i + 1].at) : Infinity;
      if (start > to || end <= start) continue;
      const mark = (a: number, b: number) => {
        if (b <= a || a > to) return;
        for (const operator of model.operators) {
          if (
            event.assignment_id &&
            event.actor_id !== operator.id &&
            !model.eligibility.some(
              (link) =>
                link.operator_id === operator.id &&
                link.assignment_id === event.assignment_id &&
                ms(link.effective_from) < b &&
                (link.effective_to === null || ms(link.effective_to) > a),
            )
          )
            continue;
          const rows = unknownJobs.get(operator.id) ?? [];
          rows.push({
            start: a,
            end: b,
            plan: null,
            known: false,
            recover: false,
            onTime: false,
            cutoff: Infinity,
          });
          unknownJobs.set(operator.id, rows);
        }
      };
      let cursor = start;
      const coverageRows = (identified.get(ticketId) ?? [])
        .filter(
          (session) =>
            ms(session.started_at) < end && (!session.ended_at || ms(session.ended_at) > start),
        )
        .sort((a, b) => ms(a.started_at) - ms(b.started_at));
      for (const session of coverageRows) {
        const a = Math.max(start, ms(session.started_at)),
          b = Math.min(end, session.ended_at ? ms(session.ended_at) : Infinity);
        mark(cursor, a);
        cursor = Math.max(cursor, b);
      }
      mark(cursor, end);
    }
  }
  return model.operators.map((operator) => {
    const jobs: Job[] = [...(unknownJobs.get(operator.id) ?? [])];
    for (const [ticketId, sessions] of groups.get(operator.id) ?? []) {
      const history = events.get(ticketId) ?? [];
      const sorted = [...sessions].sort((a, b) => ms(a.started_at) - ms(b.started_at));
      const blocks: Session[] = [];
      for (const session of sorted) {
        const previous = blocks.at(-1);
        const previousEnd = previous?.ended_at ? ms(previous.ended_at) : Infinity;
        if (previous && ms(session.started_at) <= previousEnd) {
          previous.ended_at =
            !previous.ended_at || !session.ended_at
              ? null
              : new Date(Math.max(previousEnd, ms(session.ended_at))).toISOString();
          previous.start_known = previous.start_known !== false && session.start_known !== false;
          if (session.ended_at && ms(session.ended_at) >= previousEnd)
            previous.outcome = session.outcome;
        } else blocks.push({ ...session });
      }
      for (const block of blocks) {
        const start = ms(block.started_at);
        const actualEnd =
          block.ended_at && ms(block.ended_at) <= to ? ms(block.ended_at) : Infinity;
        const beginning = history.filter((event) => ms(event.at) <= start).at(-1);
        const originalStart = beginning?.service_start ? ms(beginning.service_start) : NaN;
        const config = model.config.find(
          (config) =>
            config.kind === 'queue' &&
            config.entity_id === block.queue_id &&
            effective(config.effective_from, config.effective_to, start),
        );
        const duration = config?.data.slot_duration;
        const plan =
          duration != null && Number.isFinite(duration) && duration > 0 ? duration : null;
        const ending = history.filter((event) => ms(event.at) <= actualEnd).at(-1);
        const recover =
          Number.isFinite(actualEnd) &&
          block.outcome === 'completed' &&
          ending?.status === 'completed' &&
          ms(ending.at) === actualEnd;
        const bookedEnd = ending?.slot_end ? ms(ending.slot_end) : NaN;
        const deadline = Number.isFinite(bookedEnd)
          ? bookedEnd
          : plan === null
            ? NaN
            : start + plan * 60000;
        let cutoff = Infinity;
        if (!Number.isFinite(actualEnd) && beginning) {
          const currentConfig = model.config.find(
            (config) =>
              config.kind === 'queue' &&
              config.entity_id === block.queue_id &&
              effective(config.effective_from, config.effective_to, to),
          );
          const presentation = effectiveTicketState(
            { ...beginning, status: 'in_progress', service_start: new Date(start).toISOString() },
            to,
            currentConfig?.data.timezone ?? model.timezone,
            currentConfig?.data.working_hours,
          );
          if (presentation.derived_close_at) cutoff = ms(presentation.derived_close_at);
          const terminal = history.find(
            (event) =>
              ms(event.at) >= start && ['completed', 'cancelled', 'no_show'].includes(event.status),
          );
          if (terminal) cutoff = Math.min(cutoff, ms(terminal.at));
        }
        jobs.push({
          start,
          end: actualEnd,
          plan,
          known: block.start_known !== false && originalStart === start && plan !== null,
          recover,
          onTime: recover && Number.isFinite(deadline) && actualEnd <= deadline,
          cutoff,
        });
      }
    }
    const shifts = model.shifts.filter((shift) => shift.operator_id === operator.id);
    const shiftIds = new Set(shifts.map((shift) => shift.id));
    const availability = model.availability.filter((interval) => shiftIds.has(interval.shift_id));
    const available = (time: number) =>
      availability.some(
        (interval) =>
          effective(interval.started_at, interval.ended_at, time) &&
          shifts.some(
            (shift) =>
              shift.id === interval.shift_id && effective(shift.started_at, shift.ended_at, time),
          ),
      );
    const times = new Set([coverage, from, to]);
    const add = (time: number) => {
      if (Number.isFinite(time) && time >= coverage && time <= to) times.add(time);
    };
    for (let time = Math.ceil(coverage / 300000) * 300000; time < to; time += 300000) add(time);
    const starts = new Map<number, Job[]>(),
      ends = new Map<number, Job[]>();
    const active = new Set<Job>();
    for (const job of jobs) {
      if (job.end <= coverage) continue;
      add(job.start);
      add(job.end);
      add(job.cutoff);
      if (job.plan !== null) add(job.start + job.plan * 60000);
      if (job.start < coverage) active.add(job);
      const startJobs = starts.get(job.start) ?? [];
      startJobs.push(job);
      starts.set(job.start, startJobs);
      const endJobs = ends.get(job.end) ?? [];
      endJobs.push(job);
      ends.set(job.end, endJobs);
    }
    for (const interval of [...shifts, ...availability]) {
      add(ms(interval.started_at));
      if (interval.ended_at) add(ms(interval.ended_at));
    }
    const ordered = [...times].sort((a, b) => a - b),
      points: PressurePoint[] = [];
    let debt = 0,
      activity = 0,
      lastPlan: number | null = null,
      current: Job | null = null,
      base = 0,
      reset = false;
    const point = (at: number, slots: number | null) => {
      if (at < from) return;
      const previous = points.at(-1);
      const visibleActivity = slots === null ? null : activity;
      if (previous?.at === at && previous.slots === slots && previous.activity === visibleActivity)
        return;
      points.push({ at, slots, activity: visibleActivity });
    };
    for (let i = 0; i < ordered.length - 1; i++) {
      const left = ordered[i],
        right = ordered[i + 1];
      for (const job of ends.get(left) ?? []) active.delete(job);
      for (const job of starts.get(left) ?? []) active.add(job);
      const job = active.size === 1 ? [...active][0] : null;
      if (job?.known && left < job.cutoff) {
        if (reset) {
          debt = 0;
          activity = 0;
          reset = false;
          current = null;
        }
        if (current !== job) {
          current = job;
          base = debt;
        }
        lastPlan = job.plan!;
        point(left, base + Math.max(0, (left - job.start) / (lastPlan * 60000) - 1));
        debt = base + Math.max(0, (right - job.start) / (lastPlan * 60000) - 1);
        activity = 1 - (1 - activity) * Math.exp(-(right - left) / (lastPlan * 30000));
        point(right, debt);
        if (job.end === right) {
          if (job.recover)
            debt = job.onTime
              ? 0
              : Math.max(0, base + (right - job.start) / (lastPlan * 60000) - 1);
          point(right, debt);
          current = null;
        }
      } else if (active.size === 0 && available(left)) {
        if (reset) {
          debt = 0;
          activity = 0;
          reset = false;
        }
        current = null;
        point(left, debt);
        debt = Math.max(0, debt - (lastPlan === null ? 0 : (right - left) / (lastPlan * 60000)));
        activity *= Math.exp(-(right - left) / ((lastPlan ?? 10) * 30000));
        point(right, debt);
      } else {
        point(left, null);
        point(right, null);
        reset = true;
        current = null;
      }
    }
    if (!points.length) points.push({ at: to, slots: null });
    return { id: operator.id, points };
  });
}
