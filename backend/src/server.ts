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

async function main() {
  const app = await buildApp();

  startSubscriptionPaymentScheduler(app.log);
  startReminderScheduler(app.log);
  app.log.info({ offsets: config.reminderOffsetsMinutes }, 'reminder scheduler started');

  startFreedSlotScheduler(app.log);
  app.log.info({ claimMinutes: config.freedSlotClaimMinutes }, 'freed-slot scheduler started');

  startAiJobScheduler(app.log);
  startEditorialScheduler(app.log);
  app.log.info('ai job scheduler started');

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    stopSubscriptionPaymentScheduler();
    stopReminderScheduler();
    stopFreedSlotScheduler();
    stopAiJobScheduler();
    stopEditorialScheduler();
    await app.close();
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
