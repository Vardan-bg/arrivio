import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  cleanupFixture,
  closeApp,
  createUser,
  fakeTranslateEntries,
  getApp,
  restoreLanguageResources,
  snapshotLanguageResources,
  type LanguageResourceSnapshot,
} from './helpers';

vi.mock('../src/lib/ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/ai')>();
  return { ...actual, aiChat: vi.fn(), aiConfigured: vi.fn(() => true) };
});

import { config } from '../src/config';
import { aiChat } from '../src/lib/ai';
import { enqueueAiJob, getAiJob, runAiJobPass } from '../src/lib/aiJobs';
import { sql } from '../src/db';

const mockedChat = vi.mocked(aiChat);

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('ai job scope isolation', () => {
  let userId = '';
  let draftsBefore: LanguageResourceSnapshot[] = [];

  beforeAll(async () => {
    await getApp();
    // The processed job saves a (mock) draft for hy; capture the real row.
    draftsBefore = await snapshotLanguageResources(['hy']);
    const user = await createUser(`scope-${Date.now()}@arrivio.test`);
    userId = user.id;
    ids.userIds.push(user.id);
    mockedChat.mockImplementation(async ({ input }) => {
      const { entries, locale } = input as { entries: Record<string, string>; locale: string };
      return {
        json: fakeTranslateEntries(locale, entries),
        text: '{}',
        provider: 'gemini',
        model: 'test-model',
        usage: null,
      };
    });
  });

  afterAll(async () => {
    await restoreLanguageResources(['hy'], draftsBefore);
    await cleanupFixture(ids);
    await closeApp();
  });

  it('runs tests under a unique scope', () => {
    expect(config.jobScope.startsWith('test-')).toBe(true);
  });

  it('enqueues with the configured scope', async () => {
    const job = await enqueueAiJob({
      userId,
      purpose: 'translate.locales',
      input: { locales: ['fr'] },
    });
    expect(job.scope).toBe(config.jobScope);
    await sql`delete from ai_jobs where id = ${job.id}`;
  });

  it('claims only jobs in its own scope', async () => {
    // A job from another worker (e.g. the dev backend) must stay untouched.
    const [foreign] = await sql<{ id: string }[]>`
      insert into ai_jobs (user_id, purpose, scope, input)
      values (${userId}, 'translate.locales', 'dev-someone-else',
              ${sql.json({ locales: ['hy'] } as never)})
      returning id`;
    const own = await enqueueAiJob({
      userId,
      purpose: 'translate.locales',
      input: { locales: ['hy'] },
    });

    const processed = await runAiJobPass();
    expect(processed).toBe(1);

    const ownAfter = await getAiJob(own.id);
    expect(ownAfter?.status).toBe('done');

    const [foreignAfter] = await sql<{ status: string }[]>`
      select status from ai_jobs where id = ${foreign.id}`;
    expect(foreignAfter.status).toBe('queued');

    await sql`delete from ai_jobs where id in ${sql([foreign.id, own.id])}`;
  });
});
