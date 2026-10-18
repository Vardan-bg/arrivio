import type { SimulationMetrics, SimulationResult } from './operations';

/** Availability-weighted dispersion: a short shift is not a full-day employee.
 * One connected-pool operator contributes once, however many categories they serve.
 * This is scenario utilization, not recorded performance or an employee rating. */
export function workloadBalance(result: SimulationResult | null) {
  if (!result || result.unknown || !result.operatorLoads?.length) return null;
  const rows = result.operatorLoads.filter((r) => r.available > 0);
  if (!rows.length || rows.some((r) => !Number.isFinite(r.busy) || !Number.isFinite(r.available)))
    return null;
  const available = rows.reduce((n, r) => n + r.available, 0);
  const busy = rows.reduce((n, r) => n + r.busy, 0);
  const mean = busy / available;
  return {
    rows,
    available,
    busy,
    mean,
    deviation: rows.reduce((n, r) => n + Math.abs(r.busy - mean * r.available), 0) / available,
    maximum: Math.max(...rows.map((r) => r.busy / r.available)),
    spread:
      Math.max(...rows.map((r) => r.busy / r.available)) -
      Math.min(...rows.map((r) => r.busy / r.available)),
  };
}

/** Ignore tiny/short samples. A material imbalance can exist without any waiting. */
export function hasBalanceOpportunity(result: SimulationResult | null): boolean {
  const balance = workloadBalance(result);
  return (
    !!balance &&
    balance.rows.length >= 2 &&
    balance.rows.every((r) => r.available >= 30) &&
    balance.busy >= 60 &&
    (result?.comparison?.completed ?? 0) >= 8 &&
    balance.maximum >= 0.5 &&
    balance.spread >= 0.25 &&
    balance.deviation >= 0.1
  );
}

export function noServiceRegression(before: SimulationMetrics, after: SimulationMetrics) {
  return (
    after.waitingTicketMinutes <= before.waitingTicketMinutes + 1e-6 &&
    after.maxDelayMinutes <= before.maxDelayMinutes + 1e-6 &&
    after.waiting <= before.waiting &&
    after.completed >= before.completed &&
    after.cancelled === before.cancelled &&
    after.noShow === before.noShow &&
    after.expired === before.expired
  );
}

/** Fairness is a separate objective with stricter no-harm rules than the large
 * waiting-benefit exception. Never obtain it by dropping work, changing attendance,
 * losing a backup, increasing the busiest load, or hiding another queue's harm. */
export function balanceBenefit(before: SimulationResult, after: SimulationResult): boolean {
  const a = workloadBalance(before),
    b = workloadBalance(after);
  if (
    !hasBalanceOpportunity(before) ||
    !a ||
    !b ||
    !before.comparison ||
    !after.comparison ||
    !before.accounting ||
    !after.accounting ||
    !noServiceRegression(before.comparison, after.comparison)
  )
    return false;
  if (
    after.accounting.tickets !== before.accounting.tickets ||
    after.accounting.inService !== before.accounting.inService ||
    Math.abs(after.accounting.serviceMinutes - before.accounting.serviceMinutes) > 1e-6 ||
    Math.abs(b.busy - a.busy) > 1e-6 ||
    after.accounting.backupLossMinutes > before.accounting.backupLossMinutes + 1e-6 ||
    after.accounting.uncoveredMinutes > before.accounting.uncoveredMinutes + 1e-6 ||
    after.accounting.finishOutsideAvailabilityMinutes >
      before.accounting.finishOutsideAvailabilityMinutes + 1e-6 ||
    a.rows.length !== b.rows.length ||
    a.rows.some((r) => {
      const next = b.rows.find((n) => n.operatorId === r.operatorId);
      return !next || Math.abs(r.available - next.available) > 1e-6;
    }) ||
    b.maximum > Math.min(1, a.maximum) + 1e-6 ||
    b.spread > a.spread + 1e-6
  )
    return false;
  if (
    before.comparison.impacts.some((row) => {
      const next = after.comparison!.impacts.find(
        (r) => r.queueId === row.queueId && r.assignmentId === row.assignmentId,
      );
      return !next || !noServiceRegression(row, next);
    })
  )
    return false;
  const saved = a.deviation - b.deviation;
  return saved >= 0.05 && saved >= a.deviation * 0.25;
}
