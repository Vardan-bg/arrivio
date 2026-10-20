import { randomUUID } from 'node:crypto';

// Each test worker gets its own ai_jobs scope, so a running dev backend (or a
// parallel test file) sharing the same DB can never claim these jobs. The
// config captures this env before dotenv loads, so it wins over .env/.env.local.
process.env.JOB_SCOPE = `test-${randomUUID()}`;
// Translation memory is exercised by its own tests; job tests need deterministic
// provider calls and must not reuse rows written by an earlier run.
process.env.AI_LOCALE_CACHE = 'false';
