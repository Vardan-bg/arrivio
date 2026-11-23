import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { config } from '../src/config';
import { sql } from '../src/db';
import { cleanupAiJobs } from '../src/lib/aiJobs';
import { cleanupFixture, closeApp, createUser, getApp } from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
let userId = '';

async function insertJob(daysOld: number): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into ai_jobs
      (user_id, purpose, scope, status, input, result, attempts, max_attempts, finished_at)
    values (${userId}, 'translate.locales', ${config.jobScope}, 'done',
      ${sql.json({ locales: ['hy'], source: { greeting: 'Hello' } } as never)},
      ${sql.json({ files: { hy: true }, progress: { completed: ['hy'] } } as never)},
      1, 3, now() - make_interval(days => ${daysOld}::int))
    returning id`;
  await sql`insert into ai_job_checkpoints (job_id, locale, checkpoint)
    values (${row.id}, 'hy', ${sql.json({ values: { '["greeting"]': 'Բարեւ' } } as never)})`;
  return row.id;
}

describe('AI job retention', () => {
  beforeAll(async () => {
    await getApp();
    const user = await createUser(`cleanup-${Date.now()}@attndio.test`);
    userId = user.id;
    ids.userIds.push(user.id);
  });

  afterAll(async () => {
    await sql`delete from ai_jobs where user_id = ${userId}`;
    await cleanupFixture(ids);
    await closeApp();
  });

  it('trims the source snapshot after a day and drops old checkpoints and jobs', async () => {
    const recent = await insertJob(2);
    const week = await insertJob(8);
    const old = await insertJob(31);

    await cleanupAiJobs(Date.now());

    const [recentRow] = await sql<{ input: { source?: unknown; locales?: unknown } }[]>`
      select input from ai_jobs where id = ${recent}`;
    expect(recentRow.input.source).toBeUndefined();
    expect(recentRow.input.locales).toEqual(['hy']);

    const weekCheckpoints =
      await sql`select 1 from ai_job_checkpoints where job_id = ${week}`;
    expect(weekCheckpoints).toHaveLength(0);
    const weekRows = await sql`select 1 from ai_jobs where id = ${week}`;
    expect(weekRows).toHaveLength(1);

    const oldRows = await sql`select 1 from ai_jobs where id = ${old}`;
    expect(oldRows).toHaveLength(0);
  });
});
