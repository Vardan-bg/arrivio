import { buildApp } from './app';
import { config } from './config';
import { sql } from './db';
import { startReminderScheduler, stopReminderScheduler } from './lib/reminders';

async function main() {
  const app = await buildApp();

  startReminderScheduler(app.log);
  app.log.info({ offsets: config.reminderOffsetsMinutes }, 'reminder scheduler started');

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    stopReminderScheduler();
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
