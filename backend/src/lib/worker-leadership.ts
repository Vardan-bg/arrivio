import { sql } from '../db';

/**
 * Deployment mode for the in-process schedulers (O6).
 *
 * Reminders, freed-slot offers, subscription payments, AI jobs, editorial
 * imports and webhook delivery all mutate shared state. Running them in every
 * replica duplicates emails/offers and can double-charge work, so exactly one
 * process must own them.
 *
 * Leadership is a PostgreSQL session advisory lock held on a dedicated
 * (reserved) connection: it is atomic across replicas, released automatically
 * if the process dies, and needs no extra table or migration. A follower keeps
 * polling and takes over when the lock frees. If the leader loses its
 * connection, the scheduler callbacks are stopped before the lock is re-tried.
 */

type ReservedConnection = Awaited<ReturnType<typeof sql.reserve>>;

type LeadershipLog = {
  info: (context: Record<string, unknown>, message?: string) => void;
  warn: (context: Record<string, unknown>, message?: string) => void;
};

export type WorkerLeadershipOptions = {
  start: () => void;
  stop: () => void;
  log: LeadershipLog;
  /** Advisory-lock name; tests use a unique value to isolate the local DB. */
  lockName?: string;
  /** Follower re-check interval (default 30 s). */
  retryMs?: number;
  /** Leader connection health check (default 30 s). */
  healthCheckMs?: number;
};

export type WorkerLeadership = {
  /** Stop the owned workers (if any) and release the lock. */
  stop: () => Promise<void>;
};

export function startWorkerLeadership(options: WorkerLeadershipOptions): WorkerLeadership {
  const retryMs = options.retryMs ?? 30_000;
  const healthCheckMs = options.healthCheckMs ?? 30_000;
  const lockName = options.lockName ?? 'attndio:workers';
  let connection: ReservedConnection | null = null;
  let running = false;
  let stopped = false;
  let checking = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const stopWorkers = () => {
    if (!running) return;
    running = false;
    options.stop();
    options.log.info({}, 'background workers stopped');
  };

  const scheduleRetry = () => {
    if (stopped || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void ensureLeadership();
    }, retryMs);
    retryTimer.unref?.();
  };

  const releaseConnection = () => {
    if (!connection) return;
    try {
      connection.release();
    } catch {
      /* connection already gone */
    }
    connection = null;
  };

  const acquire = async (): Promise<boolean> => {
    const reserved = await sql.reserve();
    try {
      const [row] = await reserved<{ locked: boolean }[]>`
        select pg_try_advisory_lock(hashtextextended(${lockName}, 0)) as locked`;
      if (row?.locked) {
        connection = reserved;
        return true;
      }
      reserved.release();
      return false;
    } catch (error) {
      try {
        reserved.release();
      } catch {
        /* already released */
      }
      throw error;
    }
  };

  const startWorkers = () => {
    try {
      options.start();
      running = true;
      options.log.info({}, 'background workers started (leader)');
    } catch (error) {
      try {
        options.stop();
      } catch {
        /* best-effort partial rollback */
      }
      releaseConnection();
      throw error;
    }
  };

  const ensureLeadership = async () => {
    if (stopped) return;
    if (checking || connection) {
      if (connection && !running) startWorkers();
      return;
    }
    checking = true;
    try {
      if (!(await acquire())) {
        scheduleRetry();
        return;
      }
      // Shutdown may have started while `sql.reserve()` was pending.
      if (stopped) {
        releaseConnection();
        return;
      }
      startWorkers();
    } catch (error) {
      options.log.warn({ err: error }, 'worker leadership check failed; retrying');
      scheduleRetry();
    } finally {
      checking = false;
    }
  };

  const health = setInterval(() => {
    if (stopped || !connection) return;
    void connection`select 1`.catch(() => {
      options.log.warn({}, 'worker leadership connection lost; retrying');
      stopWorkers();
      releaseConnection();
      void ensureLeadership();
    });
  }, healthCheckMs);
  health.unref?.();

  void ensureLeadership();

  return {
    stop: async () => {
      stopped = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      clearInterval(health);
      stopWorkers();
      if (connection) {
        try {
          await connection`select pg_advisory_unlock(hashtextextended(${lockName}, 0))`;
        } catch {
          /* releasing the connection below also releases the lock */
        }
        releaseConnection();
      }
    },
  };
}
