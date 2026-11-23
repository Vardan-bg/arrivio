import { saveLanguageResource } from '../src/lib/locales';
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
import { enqueueAiJob, getAiJob, runAiJobPass, stopAiJobScheduler } from '../src/lib/aiJobs';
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
    const user = await createUser(`scope-${Date.now()}@attndio.test`);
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
  it('does not reclaim an old live job and resumes an orphan from its saved checkpoint', async () => {
    const connection = await sql.reserve();
    await connection`select pg_advisory_lock(hashtext('arrivio:ai-worker'), hashtext(${config.jobScope}))`;
    const job = await enqueueAiJob({
      userId,
      purpose: 'translate.locales',
      input: {
        locales: ['hy'],
        source: { title: 'Hello', subtitle: 'Goodbye' },
      },
    });
    await sql`insert into ai_job_checkpoints (job_id, locale, checkpoint)
      values (${job.id}, 'hy', ${sql.json({ values: { '["title"]': 'Բարեւ' } } as never)})`;
    mockedChat.mockClear();
    await sql`update ai_jobs set status = 'running', started_at = now() - interval '2 hours' where id = ${job.id}`;
    try {
      expect(await runAiJobPass()).toBe(0);
      expect((await getAiJob(job.id))?.status).toBe('running');
    } finally {
      await connection`select pg_advisory_unlock(hashtext('arrivio:ai-worker'), hashtext(${config.jobScope}))`;
      connection.release();
    }
    // No owner remains; the next pass recovers immediately, preserving progress.
    expect(await runAiJobPass()).toBe(1);
    expect((await getAiJob(job.id))?.status).toBe('done');
    expect((mockedChat.mock.calls[0][0].input as { entries: object }).entries).toEqual({
      subtitle: 'Goodbye',
    });
    await sql`delete from ai_jobs where id = ${job.id}`;
  });
  it('stops a cancelled locale without consuming all retries', async () => {
    const job = await enqueueAiJob({
      userId,
      purpose: 'translate.locales',
      input: { locales: ['hy'] },
    });
    await sql`update ai_jobs set cancel_requested = true where id = ${job.id}`;
    await runAiJobPass();
    const stopped = await getAiJob(job.id);
    expect(stopped?.status).toBe('failed');
    expect(stopped?.error).toBe('cancelled by user');
    expect(stopped?.attempts).toBe(1);
    await sql`delete from ai_jobs where id = ${job.id}`;
  });
  it('repairs only invalid leaves in a previously completed draft after a policy update', async () => {
    await saveLanguageResource('hy', { title: 'Բարեւ', confirm: 'Ջնջել' }, userId);
    const job = await enqueueAiJob({
      userId,
      purpose: 'translate.locales',
      input: {
        locales: ['hy'],
        source: { title: 'Hello', confirm: 'Type "delete" to confirm' },
      },
    });
    await sql`update ai_jobs set result = ${sql.json({ progress: { completed: ['hy'] } })} where id = ${job.id}`;
    mockedChat.mockClear();
    mockedChat.mockResolvedValueOnce({
      json: { confirm: 'Մուտքագրեք "delete" հաստատելու համար' },
      text: '{}',
      provider: 'test',
      model: 'test',
      usage: null,
    });
    await runAiJobPass();
    expect((await getAiJob(job.id))?.status).toBe('done');
    expect((mockedChat.mock.calls[0][0].input as { entries: object }).entries).toEqual({
      confirm: 'Type "delete" to confirm',
    });
    await sql`delete from ai_jobs where id = ${job.id}`;
  });
  it('does not carry other locales previous errors into a selective resume', async () => {
    const job = await enqueueAiJob({
      userId,
      purpose: 'translate.locales',
      input: {
        locales: ['hy'],
        source: { title: 'Hello' },
      },
    });
    await sql`update ai_jobs set result = ${sql.json({
      progress: { errors: { hy: 'old hy failure', fr: 'unselected fr failure' } },
    })} where id = ${job.id}`;
    mockedChat.mockClear();
    mockedChat.mockImplementation(async ({ input }) => {
      const { entries, locale } = input as { entries: Record<string, string>; locale: string };
      if (locale === 'fr') throw new Error('unselected locale was processed');
      return {
        json: fakeTranslateEntries(locale, entries),
        text: '{}',
        provider: 'gemini',
        model: 'test-model',
        usage: null,
      };
    });

    await runAiJobPass();

    const finished = await getAiJob(job.id);
    expect(finished?.status).toBe('done');
    expect((finished?.result as { errors?: Record<string, string> } | null)?.errors ?? {}).toEqual(
      {},
    );
    expect(
      mockedChat.mock.calls.every(
        ([request]) => (request.input as { locale: string }).locale === 'hy',
      ),
    ).toBe(true);
    await sql`delete from ai_jobs where id = ${job.id}`;
  });
  it('pauses a running locale at shutdown without losing checkpoint values or retry budget', async () => {
    const job = await enqueueAiJob({
      userId,
      purpose: 'translate.locales',
      input: {
        locales: ['hy'],
        source: { paused: 'Keep this value', subtitle: 'Goodbye' },
      },
    });
    await sql`insert into ai_job_checkpoints (job_id, locale, checkpoint)
      values (${job.id}, 'hy', ${sql.json({ values: { '["paused"]': 'Պահպանված' } } as never)})`;
    mockedChat.mockImplementationOnce(async () => {
      stopAiJobScheduler();
      throw new (await import('../src/lib/locale-translation')).LocaleTranslationCancelled(
        'cancelled by user',
      );
    });
    await runAiJobPass();
    // getAiJob reads slim columns; the pause state lives in the checkpoint row.
    const [paused] = await sql<
      { status: string; attempts: number }[]
    >`select status, attempts from ai_jobs where id = ${job.id}`;
    expect(paused?.status).toBe('queued');
    expect(paused?.attempts).toBe(0);
    const [checkpoint] = await sql<
      { checkpoint: unknown }[]
    >`select checkpoint from ai_job_checkpoints where job_id = ${job.id} and locale = 'hy'`;
    expect(JSON.stringify(checkpoint?.checkpoint)).toContain('Պահպանված');
    await sql`delete from ai_jobs where id = ${job.id}`;
  });
});
