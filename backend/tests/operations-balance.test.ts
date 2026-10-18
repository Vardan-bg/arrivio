import { describe, expect, it } from 'vitest';
import { workloadDefinition } from '../scripts/lib/operations-workload-data.mjs';
import { whatIfFixtures } from '../scripts/lib/operations-what-if-data.mjs';
import {
  balanceBenefit,
  hasBalanceOpportunity,
  workloadBalance,
} from '../src/lib/operations-balance';
import {
  configurationBenefit,
  suggestCategoryConfiguration,
} from '../src/lib/operations-configurations';
import {
  ms,
  simulate,
  type OperationsTimeline,
  type SimulationResult,
} from '../src/lib/operations';
const from = ms('2026-10-15T09:00:00+04:00'),
  to = ms('2026-10-15T17:00:00+04:00');
const fixture = () => {
  const row = whatIfFixtures('2026-10-15', undefined, [workloadDefinition])[0];
  return { ...row, model: row.model as OperationsTimeline };
};
const options = { retrospective: true, configuration: true, recordedArrivals: true };
const results = () => {
  const row = fixture(),
    suggestion = suggestCategoryConfiguration(row.model, from, to, row.id);
  if (suggestion.status !== 'suggested') throw new Error('Expected balance improvement');
  return {
    row,
    before: simulate(row.model, from, to, [], row.id, options)!,
    after: simulate(row.model, from, to, suggestion.changes, row.id, options)!,
    suggestion,
  };
};

describe('workload balance recommendations', () => {
  it('finds a separate, availability-weighted balance objective in an on-time queue', () => {
    const { before, after, row } = results();
    expect(hasBalanceOpportunity(before)).toBe(true);
    expect(configurationBenefit(before, after, row.id)).toBe('balance');
    expect(workloadBalance(before)!.deviation).toBeCloseTo(0.3288889);
    expect(workloadBalance(after)!.deviation).toBeCloseTo(0.0622222);
    expect(after.accounting!.serviceMinutes).toBe(before.accounting!.serviceMinutes);
    expect(after.accounting!.backupLossMinutes).toBe(0);
  });

  it('weights by available time and counts a shared operator once', () => {
    const { before } = results();
    const model = {
      ...before,
      operatorLoads: [
        { operatorId: 'full', available: 450, busy: 225 },
        { operatorId: 'short', available: 50, busy: 50 },
      ],
    };
    expect(workloadBalance(model)!.mean).toBe(0.55);
    expect(workloadBalance(model)!.deviation).toBeCloseTo(0.09);
  });

  it('does not optimize tiny samples, unknown evidence or already balanced work', () => {
    const { before, after } = results();
    expect(balanceBenefit(after, structuredClone(after))).toBe(false);
    expect(
      hasBalanceOpportunity({ ...before, comparison: { ...before.comparison!, completed: 3 } }),
    ).toBe(false);
    expect(workloadBalance({ ...before, unknown: true })).toBeNull();
    expect(
      hasBalanceOpportunity({
        ...before,
        operatorLoads: before.operatorLoads!.map((o) => ({ ...o, available: 10 })),
      }),
    ).toBe(false);
    const row = fixture();
    expect(
      suggestCategoryConfiguration({ ...row.model, events: [], sessions: [] }, from, to, row.id)
        .status,
    ).toBe('no_demand');
  });

  it.each([
    [
      'extra attendance',
      (r: SimulationResult) => {
        r.operatorLoads![0].available += 1;
      },
    ],
    [
      'lost service minutes',
      (r: SimulationResult) => {
        r.accounting!.serviceMinutes -= 1;
      },
    ],
    [
      'lost operator work',
      (r: SimulationResult) => {
        r.operatorLoads![0].busy -= 1;
      },
    ],
    [
      'lost backup',
      (r: SimulationResult) => {
        r.accounting!.backupLossMinutes = 1;
      },
    ],
    [
      'uncovered demand',
      (r: SimulationResult) => {
        r.accounting!.uncoveredMinutes = 1;
      },
    ],
    [
      'extra work after shift',
      (r: SimulationResult) => {
        r.accounting!.finishOutsideAvailabilityMinutes = 1;
      },
    ],
    [
      'more waiting',
      (r: SimulationResult) => {
        r.comparison!.waitingTicketMinutes += 1;
      },
    ],
    [
      'fewer completions',
      (r: SimulationResult) => {
        r.comparison!.completed -= 1;
      },
    ],
    [
      'hidden assignment harm',
      (r: SimulationResult) => {
        r.comparison!.impacts[0].maxDelayMinutes += 1;
      },
    ],
    [
      'changed cancellation outcomes',
      (r: SimulationResult) => {
        r.comparison!.cancelled += 1;
      },
    ],
  ] as const)('rejects fairness obtained through %s', (_, mutate) => {
    const { before, after, row } = results();
    mutate(after);
    expect(configurationBenefit(before, after, row.id)).toBeNull();
  });

  it('keeps operator-ID and input-order independence, including joint changes', () => {
    const { row, suggestion } = results(),
      m = structuredClone(row.model);
    const ids = new Map(m.operators.map((o, i) => [o.id, `renamed-${10 - i}`]));
    m.operators.reverse().forEach((o) => (o.id = ids.get(o.id)!));
    m.eligibility.reverse().forEach((o) => (o.operator_id = ids.get(o.operator_id)!));
    m.shifts.forEach((o) => (o.operator_id = ids.get(o.operator_id)!));
    m.sessions.forEach((s) => {
      if (s.operator_id) s.operator_id = ids.get(s.operator_id)!;
    });
    m.config.forEach((c) => {
      if (c.data.operator_id) c.data.operator_id = ids.get(c.data.operator_id)!;
    });
    const renamed = suggestCategoryConfiguration(m, from, to, row.id);
    expect(renamed.status).toBe('suggested');
    if (renamed.status !== 'suggested') throw new Error('Expected stable recommendation');
    expect(renamed.assessment).toEqual(suggestion.assessment);
    expect(renamed.changes).toEqual(
      suggestion.changes.map((c) => ({ ...c, operatorId: ids.get(c.operatorId)! })),
    );
  });

  it('matches a small exhaustive search of two spare desks adding one category each', () => {
    const { row, before, after } = results();
    let best = workloadBalance(before)!.deviation;
    for (const first of [0, 1, 2, 3])
      for (const second of [0, 1, 2, 3]) {
        const changes = [first, second].map((c, i) => ({
          operatorId: row.operators[i + 2].id,
          assignmentIds: [row.categories[c].id, row.categories[i + 4].id],
          queueId: row.id,
        }));
        const candidate = simulate(row.model, from, to, changes, row.id, options)!;
        if (balanceBenefit(before, candidate))
          best = Math.min(best, workloadBalance(candidate)!.deviation);
      }
    expect(workloadBalance(after)!.deviation).toBeCloseTo(best);
  });
});
