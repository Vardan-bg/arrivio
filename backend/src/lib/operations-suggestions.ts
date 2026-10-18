import {
  effective,
  ms,
  queueClosingTime,
  simulate,
  snapshot,
  durationEstimator,
  type OperationsTimeline,
  type SimulationComparison,
  type SimulationMetrics,
  type StaffOverride,
  type DurationEvidence,
  type SimulationResult,
} from './operations';

type Options = { remainingServiceMinutes?: number; chooseHistoricalPeriod?: boolean };
export type SuggestionAssessment = {
  waitingSaved: number;
  percent: number;
  completionChange: number;
  delayChange: number;
  confidence: 'moderate' | 'limited';
  improvements: { assignmentId: string | null; minutes: number }[];
  regressions: { assignmentId: string | null; minutes: number; delay: number }[];
  sensitivity: {
    assumption: 'adaptive' | 'conservative';
    saved: number;
    before: SimulationMetrics;
    after: SimulationMetrics;
  }[];
  evidence: DurationEvidence[];
  workload: {
    before: NonNullable<SimulationResult['workload']>;
    after: NonNullable<SimulationResult['workload']>;
  };
};
export type StaffingSuggestion =
  | {
      status: 'suggested';
      from: number;
      to: number;
      change: StaffOverride;
      kind: 'allocation';
      assignmentId?: string;
      tested: number;
      assessment: SuggestionAssessment;
      reducedSearch?: boolean;
    }
  | {
      status: 'unknown' | 'no_demand' | 'no_improvement' | 'limited';
      tested: number;
      reducedSearch?: boolean;
    };

/** A bounded search for robust, meaningful changes. No production writes or AI. */
export function suggestStaffingChange(
  model: OperationsTimeline,
  from: number,
  to: number,
  queueId?: string,
  options: Options = {},
): StaffingSuggestion {
  const periods = options.chooseHistoricalPeriod ? historicalSuggestionPeriods(model, queueId) : [];
  if (!periods.length) periods.push({ from, to });
  let tested = 0,
    known = false,
    demand = false,
    limited = false;
  const reliable: Extract<StaffingSuggestion, { status: 'suggested' }>[] = [];
  let reducedSearch = false;
  for (const period of periods.slice(0, 2)) {
    const profiles = new Map<string, ReturnType<typeof durationEstimator>>();
    const optionsFor = (durationAssumption: 'adaptive' | 'conservative') => {
      if (!profiles.has(durationAssumption))
        profiles.set(durationAssumption, durationEstimator(model, period.from, durationAssumption));
      return {
        recordedArrivals: true,
        remainingServiceMinutes: options.remainingServiceMinutes,
        durationAssumption,
        durationEstimates: profiles.get(durationAssumption),
      };
    };
    const baseline = simulate(model, period.from, period.to, [], queueId, optionsFor('adaptive'));
    if (!baseline || baseline.unknown || !baseline.comparison) {
      limited ||= baseline?.reason === 'scenario_limit';
      continue;
    }
    known = true;
    const before = baseline.comparison;
    if (before.waitingTicketMinutes < 10) continue;
    demand = true;
    const targets = before.impacts
      .filter(
        (r) => (!queueId || r.queueId === queueId) && r.assignmentId && r.waitingTicketMinutes > 0,
      )
      .sort(
        (a, b) =>
          b.waitingTicketMinutes - a.waitingTicketMinutes ||
          assignmentName(a.assignmentId).localeCompare(assignmentName(b.assignmentId)),
      )
      .slice(0, 3);
    function assignmentName(id: string | null) {
      return (
        model.config.find((c) => c.kind === 'assignment' && c.entity_id === id)?.data.name ??
        id ??
        ''
      );
    }
    const state = snapshot(model, period.from);
    if (!state) continue;
    const moves: {
      op: (typeof state.operators)[number];
      target: string;
      rank: number;
      notBefore: number;
    }[] = [];
    const relevant = new Set(
      model.eligibility
        .filter((e) => targets.some((t) => t.assignmentId === e.assignment_id))
        .map((e) => e.operator_id),
    );
    const shifts = model.shifts.filter((s) => relevant.has(s.operator_id));
    const transitions = [
      ...new Set(
        [...shifts, ...model.availability.filter((a) => shifts.some((s) => s.id === a.shift_id))]
          .flatMap((s) => [ms(s.started_at), s.ended_at ? ms(s.ended_at) : Infinity])
          .concat(
            model.eligibility
              .filter((e) => relevant.has(e.operator_id))
              .flatMap((e) => [
                ms(e.effective_from),
                e.effective_to ? ms(e.effective_to) : Infinity,
              ]),
          ),
      ),
    ]
      .filter((t) => t > period.from && t < period.to)
      .sort((a, b) => a - b)
      .slice(0, 8);
    const observations = [
      { at: period.from, state },
      ...transitions.map((at) => ({ at, state: snapshot(model, at) })),
    ];
    for (const observation of observations)
      for (const op of observation.state?.operators ?? []) {
        if (
          !op.onShift ||
          !op.available ||
          op.assignments.length < 2 ||
          op.unresolvedServices.length
        )
          continue;
        for (const target of targets.filter((t) => op.assignments.includes(t.assignmentId!))) {
          const cost = before.impacts
            .filter(
              (r) =>
                r.assignmentId !== target.assignmentId &&
                op.assignments.includes(r.assignmentId ?? ''),
            )
            .reduce((n, r) => n + r.waitingTicketMinutes, 0);
          if (moves.some((m) => m.op.id === op.id && m.target === target.assignmentId)) continue;
          moves.push({
            op,
            target: target.assignmentId!,
            rank: cost - target.waitingTicketMinutes,
            notBefore: Math.ceil(observation.at / 60000) * 60000,
          });
        }
      }
    moves.sort(
      (a, b) =>
        a.rank - b.rank ||
        a.op.name.localeCompare(b.op.name) ||
        assignmentName(a.target).localeCompare(assignmentName(b.target)),
    );
    // Four promising moves × six windows, at most 24 nominal trials per request
    // (12 per period if two periods were shortlisted). No combinatorial staff search.
    const heavy =
      period.to - period.from > 7200000 ||
      model.events.filter((e) => !queueId || e.queue_id === queueId).length *
        ((period.to - period.from) / 60000) >
        240000;
    reducedSearch ||= heavy;
    const budget = heavy ? 6 : periods.length > 1 ? 12 : 24;
    const count = heavy || periods.length > 1 ? 2 : 4;
    const shortMoves = moves.slice(0, count);
    const candidates: {
      change: StaffOverride;
      target: string;
    }[] = [];
    const templates = [
      [0, (period.to - period.from) / 60000],
      [15, 15],
      [0, 10],
      [10, 15],
      [20, 20],
      [0, 30],
    ];
    for (const [offset, length] of templates)
      for (const move of shortMoves) {
        const begin = Math.max(period.from + offset * 60000, move.notBefore);
        if (begin >= period.to) continue;
        const current = snapshot(model, begin)?.operators.find((o) => o.id === move.op.id);
        const shift = model.shifts.find(
          (s) => s.operator_id === move.op.id && effective(s.started_at, s.ended_at, begin),
        );
        if (!current?.onShift || !current.assignments.includes(move.target) || !shift) continue;
        const spans = model.availability.filter((a) => a.shift_id === shift.id);
        const active = spans.find((a) => effective(a.started_at, a.ended_at, begin));
        if (!active) continue;
        const changes = model.eligibility
          .filter((e) => e.operator_id === move.op.id)
          .flatMap((e) => [ms(e.effective_from), e.effective_to ? ms(e.effective_to) : Infinity]);
        const configs = model.config
          .filter(
            (c) =>
              (c.kind === 'membership' && c.data.operator_id === move.op.id) ||
              (c.kind === 'assignment' && current.assignments.includes(c.entity_id)),
          )
          .flatMap((c) => [ms(c.effective_from), c.effective_to ? ms(c.effective_to) : Infinity]);
        const limit = Math.min(
          period.to,
          begin + length * 60000,
          shift.ended_at ? ms(shift.ended_at) : Infinity,
          active?.ended_at ? ms(active.ended_at) : Infinity,
          ...changes.filter((t) => t > begin),
          ...configs.filter((t) => t > begin),
        );
        const until = Math.floor(limit / 60000) * 60000;
        if (until - begin < 60000) continue;
        const change = {
          operatorId: move.op.id,
          assignmentIds: [move.target],
          from: begin,
          to: until,
        };
        if (!candidates.some((c) => JSON.stringify(c.change) === JSON.stringify(change)))
          candidates.push({ change, target: move.target });
      }
    const nominal = [];
    for (const candidate of candidates.slice(0, budget)) {
      tested++;
      const result = simulate(
        model,
        period.from,
        period.to,
        [candidate.change],
        queueId,
        optionsFor('adaptive'),
      );
      if (!result?.comparison || result.unknown) {
        limited ||= result?.reason === 'scenario_limit';
        continue;
      }
      if (
        (result.accounting?.backupLossMinutes ?? Infinity) > 1e-6 ||
        (result.accounting?.finishOutsideAvailabilityMinutes ?? Infinity) >
          (baseline.accounting?.finishOutsideAvailabilityMinutes ?? 0) + 1e-6
      )
        continue;
      if (verifiedStaffingImprovement(before, result.comparison, queueId))
        nominal.push({
          ...candidate,
          result,
          gain: before.waitingTicketMinutes - result.comparison.waitingTicketMinutes,
        });
    }
    nominal.sort(
      (a, b) => b.gain - a.gain || a.change.to! - a.change.from! - (b.change.to! - b.change.from!),
    );
    const slowBase = nominal.length
      ? simulate(model, period.from, period.to, [], queueId, optionsFor('conservative'))
      : null;
    if (!slowBase?.comparison || slowBase.unknown) continue;
    for (const candidate of nominal.slice(0, 3)) {
      const slow = simulate(
        model,
        period.from,
        period.to,
        [candidate.change],
        queueId,
        optionsFor('conservative'),
      );
      if (
        !slow?.comparison ||
        slow.unknown ||
        (slow.accounting?.backupLossMinutes ?? Infinity) > 1e-6 ||
        (slow.accounting?.finishOutsideAvailabilityMinutes ?? Infinity) >
          (slowBase.accounting?.finishOutsideAvailabilityMinutes ?? 0) + 1e-6 ||
        !verifiedStaffingImprovement(slowBase.comparison, slow.comparison, queueId)
      )
        continue;
      const after = candidate.result.comparison!;
      const effects = after.impacts
        .map((row) => ({
          row,
          prior: before.impacts.find(
            (b) => b.queueId === row.queueId && b.assignmentId === row.assignmentId,
          )!,
        }))
        .filter((e) => e.prior);
      const slowerEffects = slow.comparison.impacts
        .map((row) => ({
          row,
          prior: slowBase.comparison!.impacts.find(
            (b) => b.queueId === row.queueId && b.assignmentId === row.assignmentId,
          )!,
        }))
        .filter((e) => e.prior);
      const regressions = new Map<
        string,
        { assignmentId: string | null; minutes: number; delay: number }
      >();
      for (const { row, prior } of [...effects, ...slowerEffects]) {
        const minutes = row.waitingTicketMinutes - prior.waitingTicketMinutes,
          delay = row.maxDelayMinutes - prior.maxDelayMinutes;
        if (minutes <= 0.01 && delay <= 0.01) continue;
        const key = JSON.stringify([row.queueId, row.assignmentId]),
          previous = regressions.get(key);
        regressions.set(key, {
          assignmentId: row.assignmentId,
          minutes: Math.max(0, minutes, previous?.minutes ?? 0),
          delay: Math.max(0, delay, previous?.delay ?? 0),
        });
      }
      const assessment: SuggestionAssessment = {
        waitingSaved: candidate.gain,
        percent: (100 * candidate.gain) / before.waitingTicketMinutes,
        completionChange: after.completed - before.completed,
        delayChange: after.maxDelayMinutes - before.maxDelayMinutes,
        confidence:
          options.remainingServiceMinutes !== undefined ||
          candidate.result.durationEvidence?.some((e) => e.source === 'planned')
            ? 'limited'
            : 'moderate',
        improvements: effects
          .filter((e) => e.row.waitingTicketMinutes < e.prior.waitingTicketMinutes - 0.01)
          .map((e) => ({
            assignmentId: e.row.assignmentId,
            minutes: e.prior.waitingTicketMinutes - e.row.waitingTicketMinutes,
          })),
        regressions: [...regressions.values()],
        sensitivity: [
          {
            assumption: 'adaptive',
            saved: candidate.gain,
            before: metrics(before),
            after: metrics(after),
          },
          {
            assumption: 'conservative',
            saved: slowBase.comparison.waitingTicketMinutes - slow.comparison.waitingTicketMinutes,
            before: metrics(slowBase.comparison),
            after: metrics(slow.comparison),
          },
        ],
        evidence: candidate.result.durationEvidence ?? [],
        workload: { before: baseline.workload!, after: candidate.result.workload! },
      };
      const proposal = {
        status: 'suggested' as const,
        ...period,
        change: candidate.change,
        kind: 'allocation' as const,
        assignmentId: candidate.target,
        tested,
        assessment,
      };
      reliable.push(proposal);
    }
  }
  const gain = (r: (typeof reliable)[number]) =>
    Math.min(...r.assessment.sensitivity.map((s) => s.saved));
  const maximumGain = Math.max(0, ...reliable.map(gain));
  // Use one global benefit band, so iteration order cannot gradually lower it.
  // Backup protection is a hard gate, rather than an opaque score bonus.
  const best = reliable
    .filter((r) => gain(r) >= maximumGain * 0.9)
    .sort(
      (a, b) =>
        (a.assessment.workload.after.spread ?? Infinity) -
          (b.assessment.workload.after.spread ?? Infinity) ||
        gain(b) - gain(a) ||
        b.change.assignmentIds.length - a.change.assignmentIds.length ||
        a.change.to! - a.change.from! - (b.change.to! - b.change.from!),
    )[0];
  return best
    ? { ...best, tested, reducedSearch }
    : {
        status: limited ? 'limited' : !known ? 'unknown' : !demand ? 'no_demand' : 'no_improvement',
        tested,
        reducedSearch,
      };
}
function metrics(c: SimulationMetrics): SimulationMetrics {
  return {
    waiting: c.waiting,
    completed: c.completed,
    cancelled: c.cancelled,
    noShow: c.noShow,
    expired: c.expired,
    inService: c.inService,
    maxDelayMinutes: c.maxDelayMinutes,
    waitingTicketMinutes: c.waitingTicketMinutes,
  };
}

/** Recheck an existing suggestion against refreshed evidence without another search. */
export function verifiedStaffingImprovement(
  before: SimulationComparison,
  after: SimulationComparison,
  queueId?: string,
) {
  const effects = before.impacts
    .filter((a) => !queueId || a.queueId === queueId)
    .map((a) => ({
      a,
      b: after.impacts.find((b) => b.queueId === a.queueId && b.assignmentId === a.assignmentId),
    }));
  const saved = effects.reduce(
    (n, e) =>
      n +
      Math.max(
        0,
        e.a.waitingTicketMinutes - (e.b?.waitingTicketMinutes ?? e.a.waitingTicketMinutes),
      ),
    0,
  );
  const added = effects.reduce(
    (n, e) =>
      n +
      Math.max(
        0,
        (e.b?.waitingTicketMinutes ?? e.a.waitingTicketMinutes) - e.a.waitingTicketMinutes,
      ),
    0,
  );
  return (
    before.waitingTicketMinutes - after.waitingTicketMinutes >=
      Math.max(10, before.waitingTicketMinutes * 0.05) &&
    after.waiting <= before.waiting &&
    after.completed >= before.completed &&
    after.maxDelayMinutes <= before.maxDelayMinutes + 1e-6 &&
    added <= saved * 0.25 &&
    effects.every(
      (e) =>
        e.b && e.b.maxDelayMinutes <= e.a.maxDelayMinutes + 5 && e.b.waiting <= e.a.waiting + 1,
    ) &&
    !harmsOtherQueues(before, after, queueId)
  );
}

function harmsOtherQueues(
  before: SimulationComparison,
  after: SimulationComparison,
  queueId?: string,
) {
  if (!queueId) return false;
  const noWorse = (a: SimulationMetrics, b: SimulationMetrics) =>
    b.waitingTicketMinutes <= a.waitingTicketMinutes + 1e-6 &&
    b.waiting <= a.waiting &&
    b.completed >= a.completed &&
    b.maxDelayMinutes <= a.maxDelayMinutes + 1e-6;
  return before.impacts.some(
    (a) =>
      a.queueId !== queueId &&
      (() => {
        const b = after.impacts.find(
          (b) => b.queueId === a.queueId && b.assignmentId === a.assignmentId,
        );
        return !b || !noWorse(a, b);
      })(),
  );
}

/** For an untouched past day, rank recorded demand windows, then verify with the real
 * simulator. This ordering is only a shortlist, never a displayed workload metric. */
export function historicalSuggestionPeriods(model: OperationsTimeline, queueId?: string) {
  const seen = new Set<string>(),
    arrivals: number[] = [];
  for (const e of [...model.events].sort((a, b) => ms(a.at) - ms(b.at) || a.id - b.id)) {
    if ((queueId && e.queue_id !== queueId) || seen.has(e.ticket_id)) continue;
    seen.add(e.ticket_id);
    if (!['waiting', 'called'].includes(e.status)) continue;
    const time = Math.max(ms(e.at), e.slot_start ? ms(e.slot_start) : ms(e.at));
    if (time >= ms(model.coverageStart) && time < ms(model.now)) arrivals.push(time);
  }
  const starts = [
    ...new Set(
      arrivals.map(
        (t) => ms(model.dayStart) + Math.floor((t - ms(model.dayStart)) / 1800000) * 1800000,
      ),
    ),
  ];
  return starts
    .map((from) => {
      const q = model.config.find(
        (c) =>
          c.kind === 'queue' &&
          (!queueId || c.entity_id === queueId) &&
          effective(c.effective_from, c.effective_to, from),
      );
      const closing = q
        ? queueClosingTime({ ...q.data, timezone: q.data.timezone ?? model.timezone }, from)
        : null;
      const to = Math.min(
        from + 3600000,
        ms(model.now),
        ms(model.dayEnd),
        closing ?? ms(model.dayEnd),
      );
      return { from, to, score: arrivals.filter((t) => t >= from && t < to).length };
    })
    .filter((p) => p.to - p.from >= 1800000)
    .sort((a, b) => b.score - a.score || a.from - b.from)
    .slice(0, 2)
    .map(({ from, to }) => ({ from, to }));
}
