import type { OperationsTimeline } from './operations';

export type DurationAssumption = 'adaptive' | 'planned' | 'conservative';
export type DurationEvidence = {
  queueId: string;
  assignmentId: string | null;
  samples: number;
  source: 'assignment' | 'queue' | 'planned';
  mean: number | null;
  upper: number | null;
};
const ms = (value: string) => new Date(value).getTime();

/** Demand-weighted reference, not a setting write. No other category's speed is
 * substituted for sparse observations, and shared participants count once. */
export function slotDurationReference(
  model: OperationsTimeline,
  from: number,
  to: number,
  queueId?: string,
) {
  const estimator = durationEstimator(model, Math.min(to, ms(model.now)), 'adaptive', {
    retrospective: true,
  });
  const tickets = new Map<string, typeof model.events>();
  for (const e of model.events) {
    if ((queueId && e.queue_id !== queueId) || ms(e.at) > Math.min(to, ms(model.now))) continue;
    const rows = tickets.get(e.ticket_id) ?? [];
    rows.push(e);
    tickets.set(e.ticket_id, rows);
  }
  const groups = new Map<string, { queueId: string; assignmentId: string | null; count: number }>();
  for (const rows of tickets.values()) {
    rows.sort((a, b) => ms(a.at) - ms(b.at) || a.id - b.id);
    const first = rows[0],
      atStart = rows.filter((e) => ms(e.at) <= from).at(-1),
      initial = atStart ?? first;
    if (!['waiting', 'called', 'in_progress'].includes(initial.status)) continue;
    const ready = Math.max(
      ms(first.at),
      initial.slot_start ? ms(initial.slot_start) : ms(first.at),
    );
    if (ready >= to) continue;
    const withdrawal = rows.find((e) => ['cancelled', 'no_show'].includes(e.status));
    if (withdrawal && ms(withdrawal.at) <= ready) continue;
    const id = JSON.stringify([initial.queue_id, initial.assignment_id]);
    const group = groups.get(id) ?? {
      queueId: initial.queue_id,
      assignmentId: initial.assignment_id,
      count: 0,
    };
    group.count++;
    groups.set(id, group);
  }
  const rows = [...groups.values()].map((g) => ({
    ...g,
    evidence: estimator.evidence(g.queueId, g.assignmentId),
  }));
  const count = rows.reduce((n, r) => n + r.count, 0),
    missing = rows
      .filter((r) => r.evidence.source !== 'assignment')
      .reduce((n, r) => n + r.count, 0);
  const minutes =
    count && !missing ? rows.reduce((n, r) => n + r.count * r.evidence.mean!, 0) / count : null;
  return {
    minutes,
    suggestedMinutes: minutes === null ? null : Math.max(1, Math.ceil(minutes)),
    count,
    missing,
    rows,
  };
}
/** Authoritative completed outcomes with complete closed service coverage by the
 * cutoff: Start for predictive callers, the recorded endpoint for retrospective
 * reviews. Retrospective policy does not borrow a different category's average. */
export function durationEstimator(
  model: OperationsTimeline,
  cutoff: number,
  mode: DurationAssumption = 'adaptive',
  policy: { retrospective?: boolean } = {},
) {
  const sessions = new Map<string, typeof model.sessions>();
  for (const s of model.sessions) {
    const rows = sessions.get(s.ticket_id) ?? [];
    rows.push(s);
    sessions.set(s.ticket_id, rows);
  }
  const outcomes = new Map<string, (typeof model.events)[number]>();
  for (const e of model.events)
    if (
      ms(e.at) <= cutoff &&
      (!outcomes.has(e.ticket_id) || ms(outcomes.get(e.ticket_id)!.at) < ms(e.at))
    )
      outcomes.set(e.ticket_id, e);
  const samples: { queueId: string; assignmentId: string | null; minutes: number }[] = [];
  for (const e of outcomes.values()) {
    const rows = sessions.get(e.ticket_id) ?? [];
    if (
      e.status !== 'completed' ||
      !e.service_start ||
      !rows.length ||
      rows.some(
        (s) => !s.ended_at || s.start_known === false || !s.operator_id || ms(s.ended_at) > cutoff,
      ) ||
      Math.abs(Math.min(...rows.map((s) => ms(s.started_at))) - ms(e.service_start)) >= 1000 ||
      !rows.some((s) => s.outcome === 'completed' && Math.abs(ms(s.ended_at!) - ms(e.at)) < 1000)
    )
      continue;
    const intervals = rows
      .map((s) => [ms(s.started_at), ms(s.ended_at!)])
      .sort((a, b) => a[0] - b[0]);
    let end = -Infinity,
      total = 0;
    for (const [a, b] of intervals) {
      total += Math.max(0, b - Math.max(a, end));
      end = Math.max(end, b);
    }
    if (total > 0 && Number.isFinite(total))
      samples.push({ queueId: e.queue_id, assignmentId: e.assignment_id, minutes: total / 60000 });
  }
  const cache = new Map<string, { values: number[]; evidence: DurationEvidence }>();
  const evidence = (queueId: string, assignmentId: string | null) => {
    const key = JSON.stringify([queueId, assignmentId]);
    if (cache.has(key)) return cache.get(key)!;
    const assignment = samples.filter(
      (s) => s.queueId === queueId && s.assignmentId === assignmentId,
    );
    const queue = samples.filter((s) => s.queueId === queueId);
    const source =
      assignment.length >= 8
        ? 'assignment'
        : !policy.retrospective && queue.length >= 20
          ? 'queue'
          : 'planned';
    const values = (source === 'assignment' ? assignment : source === 'queue' ? queue : [])
      .map((s) => s.minutes)
      .sort((a, b) => a - b);
    const row = {
      values,
      evidence: {
        queueId,
        assignmentId,
        source,
        samples: values.length,
        mean: values.length ? values.reduce((n, v) => n + v, 0) / values.length : null,
        upper: values.length
          ? // 80th percentile by rank (ceil(0.8n)-1), not floor: with 5 samples
            // floor(4)=4 would report the maximum and anchor the conservative
            // multiplier on a single outlier.
            values[Math.min(values.length - 1, Math.max(0, Math.ceil(values.length * 0.8) - 1))]
          : null,
      } as DurationEvidence,
    };
    cache.set(key, row);
    return row;
  };
  return {
    cutoff,
    mode,
    retrospective: !!policy.retrospective,
    estimate(queueId: string, assignmentId: string | null, planned: number | null | undefined) {
      if (!planned || planned <= 0) return null;
      const e = evidence(queueId, assignmentId).evidence;
      const typical =
        mode === 'planned'
          ? planned
          : policy.retrospective
            ? (e.mean ?? planned)
            : Math.max(planned, e.mean ?? planned);
      return mode === 'conservative' ? Math.max(typical * 1.2, e.upper ?? 0) : typical;
    },
    remaining(queueId: string, assignmentId: string | null, planned: number, elapsed: number) {
      const estimate = this.estimate(queueId, assignmentId, planned);
      if (estimate === null) return null;
      if (estimate > elapsed) return estimate - elapsed;
      if (mode === 'planned') return null;
      const tail = evidence(queueId, assignmentId).values.filter((v) => v > elapsed);
      if (tail.length < 3) return null;
      // Conditional residual for known long cases, never a fabricated completion.
      const residual = tail.reduce((n, v) => n + v - elapsed, 0) / tail.length;
      return mode === 'conservative' ? residual * 1.2 : residual;
    },
    evidence(queueId: string, assignmentId: string | null) {
      return evidence(queueId, assignmentId).evidence;
    },
  };
}
