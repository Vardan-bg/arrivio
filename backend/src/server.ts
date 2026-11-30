import {
  startSubscriptionPaymentScheduler,
  stopSubscriptionPaymentScheduler,
} from './lib/subscription-payments';
import { buildApp } from './app';
import { config } from './config';
import { sql } from './db';
import { startReminderScheduler, stopReminderScheduler } from './lib/reminders';
import { startFreedSlotScheduler, stopFreedSlotScheduler } from './lib/freedSlots';
import { startAiJobScheduler, stopAiJobScheduler, drainAiJobScheduler } from './lib/aiJobs';
import { startEditorialScheduler, stopEditorialScheduler } from './lib/editorial-import';
import { startWebhookScheduler, stopWebhookScheduler } from './lib/webhooks';
import { startWorkerLeadership } from './lib/worker-leadership';
import { ensureAiInitialized, refreshAiConfig } from './lib/ai-config-db';
import { captureException, flushSentry, sentryEnabled } from './lib/sentry';

async function main() {
  const app = await buildApp();

  // Admin-managed credentials: env stays active until the table is initialized,
  // then DB wins. Refresh periodically so another replica's edits (and this
  // process's own admin writes) are picked up without a restart.
  let aiConfigFailed = false;
  const reloadAiConfig = async (initialize = false) => {
    try {
      if (initialize) await ensureAiInitialized();
      await refreshAiConfig();
      if (aiConfigFailed) {
        app.log.info('ai credentials loaded from the database');
        aiConfigFailed = false;
      }
    } catch (error) {
      if (!aiConfigFailed) {
        app.log.warn({ err: error }, 'ai credential reload failed; keeping the current config');
        aiConfigFailed = true;
      }
    }
  };
  await reloadAiConfig(true);
  const aiConfigTimer = setInterval(() => void reloadAiConfig(), 30_000);
  aiConfigTimer.unref();

  const heartbeatWorkers = Object.entries(config.heartbeats.urls)
    .filter(([, url]) => Boolean(url))
    .map(([worker]) => worker);
  app.log.info({ sentry: sentryEnabled(), heartbeatWorkers }, 'observability configured');

  // Fail fast: an unhandled rejection means a caller lost an error and the
  // process may be in an undefined state. Log/capture it, flush, then let the
  // supervisor restart one clean instance (matching uncaughtException).
  process.on('unhandledRejection', (reason) => {
    app.log.error({ err: reason }, 'unhandled rejection');
    captureException(reason);
    void flushSentry().finally(() => process.exit(1));
  });
  process.on('uncaughtException', (error) => {
    app.log.error({ err: error }, 'uncaught exception');
    captureException(error);
    void flushSentry().finally(() => process.exit(1));
  });

  // One replica owns the background schedulers (O6); followers take over if
  // the leader exits or loses its database session.
  const workers = startWorkerLeadership({
    log: app.log,
    start: () => {
      startSubscriptionPaymentScheduler(app.log);
      startReminderScheduler(app.log);
      app.log.info({ offsets: config.reminderOffsetsMinutes }, 'reminder scheduler started');
      startFreedSlotScheduler(app.log);
      app.log.info({ claimMinutes: config.freedSlotClaimMinutes }, 'freed-slot scheduler started');
      startAiJobScheduler(app.log);
      startEditorialScheduler(app.log);
      app.log.info('ai job scheduler started');
      startWebhookScheduler(app.log);
      app.log.info('webhook scheduler started');
    },
    stop: () => {
      stopSubscriptionPaymentScheduler();
      stopReminderScheduler();
      stopFreedSlotScheduler();
      stopAiJobScheduler();
      stopEditorialScheduler();
      stopWebhookScheduler();
    },
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'shutting down');
    clearInterval(aiConfigTimer);
    await workers.stop();
    await drainAiJobScheduler();
    await app.close();
    await flushSentry();
    await sql.end();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
