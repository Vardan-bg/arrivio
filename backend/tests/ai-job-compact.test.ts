import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { config } from '../src/config';
import { sql } from '../src/db';
import { getLatestLocaleJob } from '../src/lib/aiJobs';
import { cleanupFixture, closeApp, createUser, getApp } from './helpers';

const jobId = '33333333-3333-4333-8333-333333333333';
const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
let userId = '';

describe('locale job status polling', () => {
  beforeAll(async () => {
    await getApp();
    const user = await createUser(`compact-${Date.now()}@attndio.test`);
    userId = user.id;
    ids.userIds.push(user.id);
  });

  afterAll(async () => {
    await sql`delete from ai_jobs where id = ${jobId}`;
    await cleanupFixture(ids);
    await closeApp();
  });

  it('reads progress and file keys, never the generated file bodies', async () => {
    // A finished payload stores every generated locale JSON under
    // `result.files` (multi-MB). The 5s status poll must not pull that blob
    // from the database: only `progress` and the locale codes come back.
    await sql`
      insert into ai_jobs (id, user_id, purpose, scope, status, input, result, created_at)
      values (${jobId}, ${userId}, 'translate.locales', ${config.jobScope}, 'running',
        ${sql.json({ locales: ['hy'] })},
        ${sql.json({
          progress: { completed: ['hy'] },
          files: { hy: { common: { loading: 'Բեռնում' } } },
        })},
        now() + interval '10 minutes')`;

    const job = await getLatestLocaleJob();
    expect(job?.id).toBe(jobId);
    const result = job!.result as {
      files: Record<string, unknown>;
      progress: { completed: string[] };
    };
    expect(result.files).toEqual({ hy: true });
    expect(result.progress.completed).toEqual(['hy']);
    expect(JSON.stringify(result)).not.toContain('Բեռնում');
  });
});
