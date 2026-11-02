/**
 * Cron/heartbeat reporting for the in-process schedulers.
 *
 * UptimeRobot "heartbeat" and Better Stack "heartbeat" checks expect a periodic
 * GET to a monitor-specific URL; a missing ping opens the incident. This module
 * is pure and injectable so the scheduler wiring stays testable without network.
 *
 * A failed worker tick pings `<url>/fail` (Better Stack convention); UptimeRobot
 * treats any non-2xx or missed ping the same way, so `ok` vs `fail` never
 * changes the URL it needs. Reporting is best-effort: a monitoring outage must
 * never break a scheduler.
 */

export const WORKER_NAMES = [
  'reminders',
  'freedSlots',
  'subscriptionPayments',
  'aiJobs',
  'editorial',
  'webhooks',
] as const;

export type WorkerName = (typeof WORKER_NAMES)[number];
export type HeartbeatOutcome = 'ok' | 'fail';

export type HeartbeatOptions = {
  urls: Partial<Record<WorkerName, string>>;
  /** Do not ping more often than this per worker (default 60 s). */
  minIntervalMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
};

export type HeartbeatSender = (worker: WorkerName, outcome?: HeartbeatOutcome) => Promise<boolean>;

export function createHeartbeatSender(options: HeartbeatOptions): HeartbeatSender {
  const minIntervalMs = options.minIntervalMs ?? 60_000;
  const timeoutMs = options.timeoutMs ?? 5_000;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const lastSent = new Map<WorkerName, number>();

  return async (worker, outcome = 'ok') => {
    const base = options.urls[worker]?.trim();
    if (!base) return false;

    const stamp = now();
    if (stamp - (lastSent.get(worker) ?? 0) < minIntervalMs) return false;
    lastSent.set(worker, stamp);

    const url =
      outcome === 'fail' ? `${base.replace(/\/+$/, '')}/fail` : base.replace(/\/+$/, '');
    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        signal: AbortSignal.timeout(timeoutMs),
      });
      return response.ok;
    } catch {
      return false;
    }
  };
}
