import {
  startSubscriptionPaymentScheduler,
  stopSubscriptionPaymentScheduler,
} from './lib/subscription-payments';
import { buildApp } from './app';
import { config } from './config';
import { sql } from './db';
import { startReminderScheduler, stopReminderScheduler } from './lib/reminders';
import { startFreedSlotScheduler, stopFreedSlotScheduler } from './lib/freedSlots';
import { startAiJobScheduler, stopAiJobScheduler } from './lib/aiJobs';
import { startEditorialScheduler, stopEditorialScheduler } from './lib/editorial-import';
import { startWebhookScheduler, stopWebhookScheduler } from './lib/webhooks';
import { captureException, flushSentry, sentryEnabled } from './lib/sentry';

async function main() {
  const app = await buildApp();

  const heartbeatWorkers = Object.entries(config.heartbeats.urls)
    .filter(([, url]) => Boolean(url))
    .map(([worker]) => worker);
  app.log.info(
    { sentry: sentryEnabled(), heartbeatWorkers },
    'observability configured',
  );

  process.on('unhandledRejection', (reason) => {
    app.log.error({ err: reason }, 'unhandled rejection');
    captureException(reason);
  });
  process.on('uncaughtException', (error) => {
    app.log.error({ err: error }, 'uncaught exception');
    captureException(error);
    void flushSentry().finally(() => process.exit(1));
  });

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

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    stopSubscriptionPaymentScheduler();
    stopReminderScheduler();
    stopFreedSlotScheduler();
    stopAiJobScheduler();
    stopEditorialScheduler();
    stopWebhookScheduler();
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
