import {
  configurationAssignments,
  durationEstimator,
  ms,
  simulate,
  type OperationsTimeline,
  type SimulationResult,
  type StaffOverride,
  type SimulationMetrics,
} from './operations';
import { verifiedStaffingImprovement, type SuggestionAssessment } from './operations-suggestions';
import { balanceBenefit, hasBalanceOpportunity, workloadBalance } from './operations-balance';

export type ConfigurationBenefit = 'standard' | 'balance' | 'tradeoff';

export type ConfigurationSuggestion =
  | {
      status: 'suggested';
      changes: StaffOverride[];
      tested: number;
      assessment: SuggestionAssessment & {
        objective: 'waiting' | 'balance';
        balanceGain: number;
        tradeoff: boolean;
        conditionalAssignments: string[];
      };
    }
  | { status: 'unknown' | 'no_demand' | 'no_improvement' | 'limited'; tested: number };

// Recommendation metadata is bounded numeric evidence, not four duplicate traces.
const metrics = (r: SimulationMetrics): SimulationMetrics => ({
  waiting: r.waiting,
  completed: r.completed,
  cancelled: r.cancelled,
  noShow: r.noShow,
  expired: r.expired,
  inService: r.inService,
  maxDelayMinutes: r.maxDelayMinutes,
  waitingTicketMinutes: r.waitingTicketMinutes,
});

/** Shared acceptance policy for fresh and refreshed proposals. Attendance cannot
 * be optimized. Strong options may trade some redundancy/evenness for >=20% and
 * 30 ticket-minutes saved; no demanded category may lose its last resource. */
export function configurationBenefit(
  before: SimulationResult | null,
  after: SimulationResult | null,
  queueId?: string,
): ConfigurationBenefit | null {
  if (
    !before ||
    !after ||
    before.unknown ||
    after.unknown ||
    !before.comparison ||
    !after.comparison ||
    !before.accounting ||
    !after.accounting
  )
    return null;
  const a = before.comparison,
    b = after.comparison;
  if (
    after.accounting.tickets !== before.accounting.tickets ||
    after.accounting.finishOutsideAvailabilityMinutes >
      before.accounting.finishOutsideAvailabilityMinutes + 1e-6 ||
    after.accounting.uncoveredMinutes > before.accounting.uncoveredMinutes + 1e-6 ||
    (after.workload?.maximum ?? Infinity) > Math.max(1, before.workload?.maximum ?? 1) + 1e-6
  )
    return null;
  const balanceLoss = (after.workload?.spread ?? 0) - (before.workload?.spread ?? 0);
  if (
    after.accounting.backupLossMinutes === 0 &&
    balanceLoss <= 0.1 &&
    verifiedStaffingImprovement(a, b, queueId)
  )
    return 'standard';
  if (balanceBenefit(before, after)) return 'balance';
  const saved = a.waitingTicketMinutes - b.waitingTicketMinutes;
  if (
    saved < Math.max(30, a.waitingTicketMinutes * 0.2) ||
    b.completed < a.completed ||
    b.waiting > a.waiting ||
    b.maxDelayMinutes > a.maxDelayMinutes + 5 ||
    balanceLoss > 0.15
  )
    return null;
  let improvements = 0,
    regressions = 0;
  for (const row of a.impacts) {
    const next = b.impacts.find(
      (r) => r.queueId === row.queueId && r.assignmentId === row.assignmentId,
    );
    if (!next) return null;
    const change = next.waitingTicketMinutes - row.waitingTicketMinutes;
    if (queueId && row.queueId !== queueId) {
      if (
        change > 1e-6 ||
        next.completed < row.completed ||
        next.waiting > row.waiting ||
        next.maxDelayMinutes > row.maxDelayMinutes + 1e-6
      )
        return null;
      continue;
    }
    if (next.waiting > row.waiting + 1 || next.maxDelayMinutes > row.maxDelayMinutes + 10)
      return null;
    improvements += Math.max(0, -change);
    regressions += Math.max(0, change);
  }
  return regressions <= improvements * 0.4 ? 'tradeoff' : null;
}

/** Bounded, whole-range category configurations. Same attendance and duration
 * evidence in each run. This deliberately does not search operator work times. */
export function suggestCategoryConfiguration(
  model: OperationsTimeline,
  from: number,
  to: number,
  queueId?: string,
): ConfigurationSuggestion {
  const profiles = {
    adaptive: durationEstimator(model, Math.min(to, ms(model.now)), 'adaptive', {
      retrospective: true,
    }),
    conservative: durationEstimator(model, Math.min(to, ms(model.now)), 'conservative', {
      retrospective: true,
    }),
  };
  const run = (changes: StaffOverride[], mode: 'adaptive' | 'conservative') =>
    simulate(model, from, to, changes, queueId, {
      recordedArrivals: true,
      retrospective: true,
      configuration: true,
      durationAssumption: mode,
      durationEstimates: profiles[mode],
    });
  const baseline = run([], 'adaptive');
  if (!baseline || baseline.unknown || !baseline.comparison)
    return { status: baseline?.reason === 'scenario_limit' ? 'limited' : 'unknown', tested: 0 };
  const balanceOpportunity = hasBalanceOpportunity(baseline);
  if (baseline.comparison.waitingTicketMinutes < 10 && !balanceOpportunity)
    return { status: 'no_demand', tested: 0 };
  const overlaps = (a: string, b: string | null) => ms(a) < to && (!b || ms(b) > from);
  const categories = new Set(
    model.config
      .filter(
        (c) =>
          c.kind === 'assignment' &&
          (!queueId || c.data.queueId === queueId) &&
          !c.data.archived_at &&
          overlaps(c.effective_from, c.effective_to),
      )
      .map((c) => c.entity_id),
  );
  const targets = baseline.comparison.impacts
    .filter(
      (r) => (!queueId || r.queueId === queueId) && r.assignmentId && r.waitingTicketMinutes > 0,
    )
    .sort((a, b) => b.waitingTicketMinutes - a.waitingTicketMinutes)
    .slice(0, 3);
  const operators = model.operators
    .map((op) => {
      const recorded = [
        ...new Set(
          model.eligibility
            .filter(
              (e) =>
                e.operator_id === op.id &&
                categories.has(e.assignment_id) &&
                overlaps(e.effective_from, e.effective_to),
            )
            .map((e) => e.assignment_id),
        ),
      ].sort();
      const allowed = configurationAssignments(model, op.id, from, to).filter((id) =>
        categories.has(id),
      );
      const load = baseline.operatorLoads?.find((r) => r.operatorId === op.id);
      return {
        ...op,
        recorded,
        allowed,
        utilization: load && load.available > 0 ? load.busy / load.available : Infinity,
      };
    })
    .filter((o) => o.allowed.length && o.utilization !== Infinity)
    .sort((a, b) => a.utilization - b.utilization || a.name.localeCompare(b.name));
  const candidates: StaffOverride[][] = [],
    seen = new Set<string>();
  const add = (changes: StaffOverride[]) => {
    if (!changes.length || changes.some((c) => c.assignmentIds.length === 0)) return;
    const signature = JSON.stringify(
      [...changes]
        .sort((a, b) => a.operatorId.localeCompare(b.operatorId))
        .map((c) => [c.operatorId, [...c.assignmentIds].sort()]),
    );
    if (!seen.has(signature)) {
      seen.add(signature);
      candidates.push(changes);
    }
  };
  const change = (id: string, ids: string[]): StaffOverride => ({
    operatorId: id,
    assignmentIds: [...new Set(ids)].sort(),
    queueId,
  });
  // A person can already be trained for a category yet only cover it during part
  // of the day. Test a stable whole-period union as a real configuration change.
  for (const op of operators) {
    const links = model.eligibility.filter(
      (e) =>
        e.operator_id === op.id &&
        categories.has(e.assignment_id) &&
        overlaps(e.effective_from, e.effective_to),
    );
    if (
      op.recorded.length &&
      links.some((e) => ms(e.effective_from) > from || (e.effective_to && ms(e.effective_to) < to))
    )
      add([change(op.id, op.recorded)]);
  }
  // Add useful overlap first, keeping existing categories for substitution. Then
  // test modest removals and coordinated hand-offs, not just single-category focus.
  for (const target of targets) {
    const id = target.assignmentId!;
    for (const op of operators
      .filter((o) => o.allowed.includes(id) && !o.recorded.includes(id))
      .slice(0, 4))
      add([change(op.id, [...op.recorded, id])]);
  }
  for (const target of targets) {
    const id = target.assignmentId!;
    for (const op of operators.filter((o) => o.recorded.includes(id) && o.recorded.length > 1)) {
      for (const donor of op.recorded.filter((a) => a !== id))
        add([
          change(
            op.id,
            op.recorded.filter((a) => a !== donor),
          ),
        ]);
    }
  }
  for (const target of targets) {
    const id = target.assignmentId!;
    for (const receiver of operators
      .filter((o) => o.allowed.includes(id) && !o.recorded.includes(id))
      .slice(0, 3)) {
      const donor = [...operators]
        .reverse()
        .find((o) => o.id !== receiver.id && o.recorded.includes(id) && o.recorded.length > 1);
      if (donor)
        add([
          change(receiver.id, [...receiver.recorded, id]),
          change(
            donor.id,
            donor.recorded.filter((a) => a !== id),
          ),
        ]);
    }
  }
  // On-time but uneven work needs targets even when no category has a backlog.
  // Keep existing coverage first; try a hand-off only if the donor retains work.
  // These are conditional skills unless recorded eligibility proves otherwise.
  const waitingCandidates = candidates.splice(0);
  // hasBalanceOpportunity already requires a non-null baseline balance; the
  // explicit check keeps that coupling local instead of a non-null assertion.
  const baselineBalance = balanceOpportunity ? workloadBalance(baseline) : null;
  if (baselineBalance) {
    const mean = baselineBalance.mean;
    const donors = operators
      .filter((o) => o.utilization > mean)
      .sort((a, b) => b.utilization - a.utilization || a.name.localeCompare(b.name))
      .slice(0, 3);
    const receivers = operators.filter((o) => o.utilization < mean).slice(0, 3);
    for (let rank = 0; rank < 2; rank++)
      for (const donor of donors) {
        const id = [...donor.recorded].sort(
          (a, b) =>
            (baseline.assignments.find((r) => r.id === b)?.serviceMinutes ?? 0) -
              (baseline.assignments.find((r) => r.id === a)?.serviceMinutes ?? 0) ||
            a.localeCompare(b),
        )[rank];
        if (!id) continue;
        for (const receiver of receivers.filter(
          (r) =>
            donor.utilization - r.utilization >= 0.25 &&
            r.allowed.includes(id) &&
            !r.recorded.includes(id),
        )) {
          add([change(receiver.id, [...receiver.recorded, id])]);
          if (donor.recorded.length > 1)
            add([
              change(receiver.id, [...receiver.recorded, id]),
              change(
                donor.id,
                donor.recorded.filter((a) => a !== id),
              ),
            ]);
        }
      }
  }
  const balanceCandidates = candidates.splice(0);
  const initialCandidates = balanceOpportunity
    ? [...waitingCandidates.slice(0, 6), ...balanceCandidates, ...waitingCandidates.slice(6)].slice(
        0,
        18,
      )
    : waitingCandidates.slice(0, 24);
  const nominal: {
    changes: StaffOverride[];
    result: SimulationResult;
    tier: ConfigurationBenefit;
  }[] = [];
  let tested = 0,
    limited = false;
  for (const changes of initialCandidates) {
    tested++;
    const result = run(changes, 'adaptive'),
      tier = configurationBenefit(baseline, result, queueId);
    if (result?.reason === 'scenario_limit') limited = true;
    if (result && tier) nominal.push({ changes, result, tier });
  }
  if (balanceOpportunity) {
    // A single move can leave a second busy desk untouched. Combine only a few
    // useful, disjoint changes and re-simulate the joint configuration, never sum
    // independent gains. The total nominal budget remains 24, not a Cartesian search.
    const partial = [...nominal]
      .sort(
        (a, b) =>
          (workloadBalance(a.result)?.deviation ?? Infinity) -
          (workloadBalance(b.result)?.deviation ?? Infinity),
      )
      .slice(0, 6);
    for (let i = 0; i < partial.length && tested < 24; i++)
      for (let j = i + 1; j < partial.length && tested < 24; j++) {
        const edits = [...partial[i].changes, ...partial[j].changes];
        if (new Set(edits.map((c) => c.operatorId)).size !== edits.length) continue;
        const previous = candidates.length;
        add(edits);
        if (candidates.length === previous) continue;
        tested++;
        const result = run(edits, 'adaptive'),
          tier = configurationBenefit(baseline, result, queueId);
        if (result?.reason === 'scenario_limit') limited = true;
        if (result && tier) nominal.push({ changes: edits, result, tier });
      }
  }
  nominal.sort(
    (a, b) =>
      Number(a.tier === 'balance') - Number(b.tier === 'balance') ||
      a.result.comparison!.waitingTicketMinutes - b.result.comparison!.waitingTicketMinutes ||
      (workloadBalance(a.result)?.deviation ?? Infinity) -
        (workloadBalance(b.result)?.deviation ?? Infinity),
  );
  const slowBase = nominal.length ? run([], 'conservative') : null;
  const reliable: Extract<ConfigurationSuggestion, { status: 'suggested' }>[] = [];
  for (const candidate of nominal.slice(0, 4)) {
    const slower = run(candidate.changes, 'conservative'),
      slowTier = configurationBenefit(slowBase, slower, queueId);
    if (!slowBase?.comparison || !slower?.comparison || !slowTier) continue;
    const robustWaiting = candidate.tier !== 'balance' && slowTier !== 'balance';
    const robustBalance =
      balanceBenefit(baseline, candidate.result) && balanceBenefit(slowBase, slower);
    // A different objective succeeding in each model is not robust evidence for either.
    if (!robustWaiting && !robustBalance) continue;
    const after = candidate.result.comparison!,
      before = baseline.comparison;
    const improvements: SuggestionAssessment['improvements'] = [];
    const regressions = new Map<string, SuggestionAssessment['regressions'][number]>();
    for (const row of after.impacts) {
      const prior = before.impacts.find(
        (r) => r.queueId === row.queueId && r.assignmentId === row.assignmentId,
      );
      if (!prior) continue;
      const minutes = prior.waitingTicketMinutes - row.waitingTicketMinutes;
      if (minutes > 0.01) improvements.push({ assignmentId: row.assignmentId, minutes });
    }
    for (const [a, b] of [
      [before, after],
      [slowBase.comparison, slower.comparison],
    ])
      for (const row of b.impacts) {
        const prior = a.impacts.find(
          (r) => r.queueId === row.queueId && r.assignmentId === row.assignmentId,
        );
        if (!prior) continue;
        const minutes = row.waitingTicketMinutes - prior.waitingTicketMinutes,
          delay = row.maxDelayMinutes - prior.maxDelayMinutes;
        if (
          minutes <= 0.01 &&
          delay <= 0.01 &&
          row.waiting <= prior.waiting &&
          row.completed >= prior.completed
        )
          continue;
        const id = JSON.stringify([row.queueId, row.assignmentId]),
          previous = regressions.get(id);
        regressions.set(id, {
          assignmentId: row.assignmentId,
          minutes: Math.max(0, minutes, previous?.minutes ?? 0),
          delay: Math.max(0, delay, previous?.delay ?? 0),
        });
      }
    const conditionalAssignments = [
      ...new Set(
        candidate.changes.flatMap((c) =>
          c.assignmentIds.filter(
            (id) => !operators.find((o) => o.id === c.operatorId)!.recorded.includes(id),
          ),
        ),
      ),
    ];
    const saved = before.waitingTicketMinutes - after.waitingTicketMinutes;
    // Balance gain needs all four dispersions: a candidate (or the slower
    // variant) with no available operator time has no workloadBalance, and a
    // missing one must not throw out of the suggestion path.
    const gainBalances = [
      workloadBalance(baseline),
      workloadBalance(candidate.result),
      workloadBalance(slowBase),
      workloadBalance(slower),
    ];
    const balanceGain = gainBalances.every((b) => b !== null)
      ? Math.min(
          gainBalances[0]!.deviation - gainBalances[1]!.deviation,
          gainBalances[2]!.deviation - gainBalances[3]!.deviation,
        )
      : 0;
    reliable.push({
      status: 'suggested',
      changes: candidate.changes,
      tested,
      assessment: {
        objective: robustWaiting ? 'waiting' : 'balance',
        balanceGain,
        waitingSaved: saved,
        percent: before.waitingTicketMinutes > 0 ? (100 * saved) / before.waitingTicketMinutes : 0,
        completionChange: after.completed - before.completed,
        delayChange: after.maxDelayMinutes - before.maxDelayMinutes,
        confidence:
          conditionalAssignments.length ||
          candidate.result.durationEvidence?.some((e) => e.source === 'planned')
            ? 'limited'
            : 'moderate',
        improvements,
        regressions: [...regressions.values()],
        evidence: candidate.result.durationEvidence ?? [],
        workload: { before: baseline.workload!, after: candidate.result.workload! },
        sensitivity: [
          { assumption: 'adaptive', saved, before: metrics(before), after: metrics(after) },
          {
            assumption: 'conservative',
            saved:
              slowBase.comparison.waitingTicketMinutes - slower.comparison.waitingTicketMinutes,
            before: metrics(slowBase.comparison),
            after: metrics(slower.comparison),
          },
        ],
        tradeoff: candidate.tier === 'tradeoff' || slowTier === 'tradeoff',
        conditionalAssignments,
      },
    });
  }
  const gain = (r: (typeof reliable)[number]) =>
    Math.min(...r.assessment.sensitivity.map((s) => s.saved));
  const waitingOptions = reliable.filter((r) => r.assessment.objective === 'waiting');
  const pool = waitingOptions.length ? waitingOptions : reliable;
  const max = Math.max(0, ...pool.map(gain));
  const best = pool
    .filter((r) => !waitingOptions.length || gain(r) >= max * 0.9)
    .sort(
      (a, b) =>
        Number(a.assessment.tradeoff) - Number(b.assessment.tradeoff) ||
        (waitingOptions.length
          ? (a.assessment.workload.after.spread ?? Infinity) -
            (b.assessment.workload.after.spread ?? Infinity)
          : b.assessment.balanceGain - a.assessment.balanceGain) ||
        gain(b) - gain(a) ||
        a.changes.length - b.changes.length,
    )[0];
  return best ? { ...best, tested } : { status: limited ? 'limited' : 'no_improvement', tested };
}
