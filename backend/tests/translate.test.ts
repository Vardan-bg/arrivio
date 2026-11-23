import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  auth,
  cleanupFixture,
  closeApp,
  createUser,
  fakeTranslateEntries,
  getApp,
  fixtureToken,
  restoreLanguageResources,
  scriptifyValue,
  snapshotLanguageResources,
  type LanguageResourceSnapshot,
} from './helpers';

vi.mock('../src/lib/ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/ai')>();
  return { ...actual, aiChat: vi.fn(), aiConfigured: vi.fn(() => true) };
});

vi.mock('../src/lib/textTranslate', () => ({
  translateTexts: vi.fn(async () => null),
  resolveTextTranslators: vi.fn(() => []),
}));

import { aiChat, aiConfigured } from '../src/lib/ai';
import { runAiJobPass } from '../src/lib/aiJobs';
import { resolveTextTranslators, translateTexts } from '../src/lib/textTranslate';
import { readEnglishLocale, UNTRANSLATED_SECTIONS } from '../src/lib/translate';
import { sql } from '../src/db';
import { config } from '../src/config';

const mockedChat = vi.mocked(aiChat);
const mockedConfigured = vi.mocked(aiConfigured);

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

/** Every locale code this suite translates (its drafts get snapshot/restored). */
const SELECT_ALL_LOCALES = [
  'zh-CN',
  'hi',
  'es',
  'ar',
  'fr',
  'bn',
  'pt',
  'id',
  'ur',
  'ru',
  'de',
  'ja',
  'vi',
  'tr',
  'ko',
  'it',
  'th',
  'fa',
  'pl',
  'nl',
  'sv',
];
const TOUCHED_LOCALES = ['hy', ...SELECT_ALL_LOCALES];

/** Deep-scriptify a locale file the same way `fakeTranslateEntries` does. */
const toArmenian = (node: unknown): unknown =>
  typeof node === 'string'
    ? scriptifyValue(node, 'ա')
    : Array.isArray(node)
      ? node.map(toArmenian)
      : node && typeof node === 'object'
        ? Object.fromEntries(Object.entries(node).map(([key, value]) => [key, toArmenian(value)]))
        : node;

/**
 * Expected stored locale file: translatable sections are scriptified, while
 * UNTRANSLATED_SECTIONS (legal) stay in the English source by design.
 */
const toArmenianFile = (en: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(en).map(([key, value]) => [
      key,
      UNTRANSLATED_SECTIONS.has(key) ? value : toArmenian(value),
    ]),
  );

describe('ui locale translation (K1, AI job queue)', () => {
  let adminToken = '';
  let userToken = '';
  let adminId = '';
  let jobId = '';
  let draftsBefore: LanguageResourceSnapshot[] = [];

  beforeEach(async () => {
    vi.mocked(translateTexts).mockReset().mockResolvedValue(null);
    // Generation now reuses stored drafts, including partial published drafts.
    // Each provider-behavior test needs its own empty draft state.
    await sql`delete from language_resources where code in ${sql(TOUCHED_LOCALES)}`;
  });

  beforeAll(async () => {
    await getApp();
    const admin = await createUser(`tr-admin-${Date.now()}@attndio.test`);
    ids.userIds.push(admin.id);
    adminId = admin.id;
    await sql`update profiles set is_admin = true where id = ${admin.id}`;
    adminToken = fixtureToken(admin.email);

    const user = await createUser(`tr-user-${Date.now()}@attndio.test`);
    ids.userIds.push(user.id);
    userToken = fixtureToken(user.email);

    // The worker now writes drafts itself; capture the pre-test state so a dev
    // database with real generated drafts is restored afterwards.
    draftsBefore = await snapshotLanguageResources(TOUCHED_LOCALES);
  });

  afterAll(async () => {
    await restoreLanguageResources(TOUCHED_LOCALES, draftsBefore);
    await cleanupFixture(ids);
    await closeApp();
  });

  it('reads the English locale file', () => {
    const source = readEnglishLocale();
    expect(source.common).toBeTruthy();
    expect(typeof source).toBe('object');
  });

  it('rejects non-admins', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(userToken),
      payload: { locales: ['hy'] },
    });
    expect(res.statusCode).toBe(403);
  });

  it('rejects an empty locale list', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: [] },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects an unknown locale code', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['zz-ZZ'] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'unknown_locale' });
  });

  it('queues the translation and the worker fills the locale files', async () => {
    const app = await getApp();
    mockedChat.mockImplementation(async ({ purpose, input }) => {
      expect(purpose).toBe('translate.locales');
      const { entries, locale } = input as { entries: Record<string, string>; locale: string };
      if (locale === 'fr') {
        const [running] = await sql`select status, result from ai_jobs where id = ${jobId}`;
        expect(running.status).toBe('running');
        expect(running.result.progress.completed).toEqual(['hy']);
        expect(running.result.progress.currentLocale).toBe('fr');
        expect(running.result.files).toBeUndefined();
        const [draft] = await sql`select data from language_resources where code = 'hy'`;
        expect(draft.data).toEqual(toArmenianFile(readEnglishLocale()));
      }
      return {
        json: fakeTranslateEntries(locale, entries),
        text: '{}',
        provider: 'gemini',
        model: 'test-model',
        usage: null,
      };
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy', 'fr'] },
    });
    expect(res.statusCode).toBe(200);
    jobId = (res.json() as { jobId: string }).jobId;

    const [queued] = await sql<{ status: string }[]>`
      select status from ai_jobs where id = ${jobId}`;
    expect(queued.status).toBe('queued');

    const duplicates = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: 'POST',
          url: '/api/admin/translate-locales',
          headers: auth(adminToken),
          payload: { locales: ['fr', 'hy'] },
        }),
      ),
    );
    expect(duplicates.map((response) => response.json().jobId)).toEqual([jobId, jobId]);
    const conflicting = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['de'] },
    });
    expect(conflicting.statusCode).toBe(409);
    const latest = await app.inject({
      method: 'GET',
      url: '/api/ai/jobs?purpose=translate.locales',
      headers: auth(adminToken),
    });
    expect(latest.json().job.id).toBe(jobId);
    const denied = await app.inject({
      method: 'GET',
      url: '/api/ai/jobs?purpose=translate.locales',
      headers: auth(userToken),
    });
    expect(denied.statusCode).toBe(403);

    await runAiJobPass();

    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(adminToken),
    });
    expect(jobRes.statusCode).toBe(200);
    const { job } = jobRes.json() as {
      job: {
        status: string;
        provider: string;
        result: { files: Record<string, Record<string, unknown>> };
      };
    };
    expect(job.status).toBe('done');
    expect(job.provider).toBe('gemini');
    expect(job.result.files).toEqual({ fr: true, hy: true });
    const en = readEnglishLocale();

    // Refresh safety: the worker saved both locales as PG drafts while the job
    // ran. The stored content is the new draft; nothing is live until the admin
    // publishes it (`version` differs from `published_version`).
    const drafts = await sql<
      {
        code: string;
        data: Record<string, unknown>;
        version: string;
        updated_by: string | null;
        published_version: string | null;
      }[]
    >`
      select code, data, version, updated_by, published_version from language_resources
      where code in ${sql(['fr', 'hy'])} order by code`;
    expect(drafts.map((row) => row.code)).toEqual(['fr', 'hy']);
    for (const draft of drafts) {
      if (draft.code === 'hy') expect(draft.data).toEqual(toArmenianFile(en));
      else expect(typeof draft.data).toBe('object');
      expect(draft.updated_by).toBe(adminId);
      expect(draft.published_version).not.toBe(draft.version);
    }
  });

  it('hides a job from other users and 404s unknown ids', async () => {
    const app = await getApp();
    const other = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(userToken),
    });
    expect(other.statusCode).toBe(403);

    const missing = await app.inject({
      method: 'GET',
      url: '/api/ai/jobs/11111111-1111-1111-1111-111111111111',
      headers: auth(adminToken),
    });
    expect(missing.statusCode).toBe(404);
  });

  it('returns 503 when no AI provider is configured', async () => {
    const app = await getApp();
    mockedConfigured.mockReturnValueOnce(false);
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy'] },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'ai_not_configured' });
  });

  it('refuses a text-only job when no text API is configured', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy'], useAi: false },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'text_translate_not_configured' });
  });

  it('runs a text-only job through the text APIs without AI', async () => {
    const app = await getApp();
    vi.mocked(resolveTextTranslators).mockReturnValueOnce([
      { id: 'google', translate: vi.fn(async (texts: string[]) => texts) },
    ]);
    vi.mocked(translateTexts).mockImplementation(async (texts) => ({
      values: texts.map((text) => scriptifyValue(text, 'ա')),
      provider: 'google',
      model: 'translate-api',
    }));
    mockedChat.mockClear();

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy'], useAi: false },
    });
    expect(res.statusCode).toBe(200);
    const { jobId } = res.json() as { jobId: string };
    await runAiJobPass();
    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(adminToken),
    });
    const { job } = jobRes.json() as {
      job: { status: string; provider: string; result: { files: Record<string, unknown> } };
    };
    expect(job.status).toBe('done');
    expect(job.provider).toBe('google');
    expect(job.result.files.hy).toBe(true);
    expect(mockedChat).not.toHaveBeenCalled();
  });

  it('accepts a select-all sized locale set', async () => {
    const app = await getApp();
    const locales = SELECT_ALL_LOCALES;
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
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales },
    });
    expect(res.statusCode).toBe(200);
    const { jobId } = res.json() as { jobId: string };
    await runAiJobPass();
    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(adminToken),
    });
    const { job } = jobRes.json() as {
      job: { status: string; result: { files: Record<string, unknown>; errors?: unknown } };
    };
    expect(job.status).toBe('done');
    expect(Object.keys(job.result.files).length).toBe(locales.length);
    expect(job.result.errors).toBeUndefined();
    // This deliberately translates the complete UI into 21 languages and persists
    // every draft. Keep its assertions, but allow for the expanded English source.
  }, 180_000);

  it('retries a locale that failed once and still returns it', async () => {
    const app = await getApp();
    const calls = new Map<string, number>();
    mockedChat.mockImplementation(async ({ input }) => {
      const { entries, locale } = input as { entries: Record<string, string>; locale: string };
      const count = (calls.get(locale) ?? 0) + 1;
      calls.set(locale, count);
      // A locale aborts on its first failing chunk, so one throw fails the
      // whole first pass for fr; the retry pass then succeeds.
      if (locale === 'fr' && count === 1) throw new Error('transient');
      return {
        json: fakeTranslateEntries(locale, entries),
        text: '{}',
        provider: 'gemini',
        model: 'test-model',
        usage: null,
      };
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy', 'fr'] },
    });
    const { jobId } = res.json() as { jobId: string };
    await runAiJobPass();
    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(adminToken),
    });
    const { job } = jobRes.json() as {
      job: {
        status: string;
        result: { files: Record<string, unknown>; errors?: Record<string, string> };
      };
    };
    expect(job.status).toBe('done');
    expect(Object.keys(job.result.files).sort()).toEqual(['fr', 'hy']);
    expect(job.result.errors).toBeUndefined();
  });

  it('keeps finished locales ready when another locale keeps failing', async () => {
    const app = await getApp();
    mockedChat.mockImplementation(async ({ input }) => {
      const { entries, locale } = input as { entries: Record<string, string>; locale: string };
      if (locale === 'fr') throw new Error('provider exploded');
      return {
        json: fakeTranslateEntries(locale, entries),
        text: '{}',
        provider: 'gemini',
        model: 'test-model',
        usage: null,
      };
    });
    // Drop fr's draft (left by earlier tests) so "not saved" is observable.
    await sql`delete from language_resources where code = 'fr'`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy', 'fr'] },
    });
    const { jobId } = res.json() as { jobId: string };
    await runAiJobPass();
    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(adminToken),
    });
    const { job } = jobRes.json() as {
      job: {
        status: string;
        result: { files: Record<string, unknown>; errors?: Record<string, string> };
      };
    };
    expect(job.status).toBe('done');
    expect(job.result.files.hy).toBeTruthy();
    expect(job.result.files.fr).toBeUndefined();
    expect(job.result.errors?.fr).toContain('provider exploded');

    // Only the finished locale is stored as a draft.
    const saved = await sql<{ code: string }[]>`
      select code from language_resources where code in ${sql(['fr', 'hy'])} order by code`;
    expect(saved.map((row) => row.code)).toEqual(['hy']);
  });

  it('prefers the AI chain when Use AI is on', async () => {
    const app = await getApp();
    mockedChat.mockClear();
    vi.mocked(translateTexts).mockClear();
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

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy'] },
    });
    const { jobId } = res.json() as { jobId: string };
    await runAiJobPass();
    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(adminToken),
    });
    const { job } = jobRes.json() as {
      job: { status: string; provider: string; result: { files: Record<string, unknown> } };
    };
    expect(job.status).toBe('done');
    expect(job.provider).toBe('gemini');
    expect(job.result.files.hy).toBeTruthy();
    expect(vi.mocked(translateTexts)).not.toHaveBeenCalled();
  });

  it('pins a text-only job to the text translator when Use AI is off', async () => {
    const app = await getApp();
    vi.mocked(resolveTextTranslators).mockReturnValueOnce([
      { id: 'google', translate: vi.fn(async (texts: string[]) => texts) },
    ]);
    vi.mocked(translateTexts).mockImplementation(async (texts) => ({
      values: texts.map((text) => scriptifyValue(text, 'ա')),
      provider: 'google',
      model: 'translate-api',
    }));
    mockedChat.mockClear();

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy'], useAi: false },
    });
    const { jobId } = res.json() as { jobId: string };
    await runAiJobPass();
    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(adminToken),
    });
    const { job } = jobRes.json() as {
      job: {
        status: string;
        provider: string;
        result: { files: Record<string, Record<string, Record<string, unknown>>> };
      };
    };
    expect(job.status).toBe('done');
    expect(job.provider).toBe('google');
    const en = readEnglishLocale();
    const loading = (en.common as Record<string, unknown>).loading;
    const [draft] = await sql<{ data: Record<string, unknown> }[]>`
      select data from language_resources where code = 'hy'`;
    expect((draft.data.common as Record<string, unknown>).loading).toBe(
      scriptifyValue(loading as string, 'ա'),
    );
    expect(mockedChat).not.toHaveBeenCalled();
  });

  it('fails a locale whose AI output changes placeholders', async () => {
    const app = await getApp();
    mockedChat.mockImplementation(async ({ input }) => {
      const { entries, locale } = input as { entries: Record<string, string>; locale: string };
      const translated = fakeTranslateEntries(locale, entries);
      return {
        json:
          locale === 'hy'
            ? Object.fromEntries(
                Object.entries(translated).map(([key, value]) => [
                  key,
                  value.replace(/\{\{(\w+)\}\}/g, '[$1]'),
                ]),
              )
            : translated,
        text: '{}',
        provider: 'gemini',
        model: 'test-model',
        usage: null,
      };
    });
    // The locale falls through to the text APIs, which are down here: the
    // placeholder failure must still surface in the job's error list.
    vi.mocked(translateTexts).mockImplementationOnce(async () => {
      throw new Error('all text translation providers failed: quota');
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy', 'fr'] },
    });
    const { jobId } = res.json() as { jobId: string };
    await runAiJobPass();
    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(adminToken),
    });
    const { job } = jobRes.json() as {
      job: {
        status: string;
        result: { files: Record<string, unknown>; errors?: Record<string, string> };
      };
    };
    expect(job.status).toBe('done');
    expect(job.result.files.fr).toBeTruthy();
    expect(job.result.files.hy).toBeUndefined();
    expect(job.result.errors?.hy).toContain('changed placeholders');
  }, 90_000);

  it('fails a locale whose AI output leaves English words untranslated', async () => {
    const app = await getApp();
    mockedChat.mockImplementation(async ({ input }) => {
      const { entries, locale } = input as { entries: Record<string, string>; locale: string };
      const translated = fakeTranslateEntries(locale, entries);
      // One value comes back still in English: the script guard must fail the
      // locale rather than draft a half-translated file.
      if (locale === 'hy') translated['common.loading'] = entries['common.loading'];
      return {
        json: translated,
        text: '{}',
        provider: 'gemini',
        model: 'test-model',
        usage: null,
      };
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy', 'fr'] },
    });
    const { jobId } = res.json() as { jobId: string };
    await runAiJobPass();
    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(adminToken),
    });
    const { job } = jobRes.json() as {
      job: {
        status: string;
        result: { files: Record<string, unknown>; errors?: Record<string, string> };
      };
    };
    expect(job.status).toBe('done');
    expect(job.result.files.fr).toBeTruthy();
    expect(job.result.files.hy).toBeUndefined();
    expect(job.result.errors?.hy).toContain('untranslated Latin words');
  }, 90_000);

  it('fails a Latin locale that echoes English instead of drafting it', async () => {
    const app = await getApp();
    mockedChat.mockImplementation(async ({ input }) => {
      const { entries } = input as { entries: Record<string, string> };
      return {
        json: entries,
        text: '{}',
        provider: 'gemini',
        model: 'test-model',
        usage: null,
      };
    });
    await sql`delete from language_resources where code = 'es'`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['es'], force: true },
    });
    const { jobId } = res.json() as { jobId: string };
    await runAiJobPass();
    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(adminToken),
    });
    const { job } = jobRes.json() as { job: { status: string; error: string | null } };
    expect(job.status).toBe('failed');
    expect(job.error).toContain('untranslated locale');
    const [draft] = await sql`select code from language_resources where code = 'es'`;
    expect(draft).toBeUndefined();
  });

  it('resumes a durable partial locale with its source snapshot after worker restart', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['fr'], useAi: true },
    });
    const id = res.json().jobId as string;
    await sql`update ai_jobs set max_attempts = 1,
      input = input || ${sql.json({ source: { first: 'Hello', second: 'Next' } })}
      where id = ${id}`;
    mockedChat
      .mockResolvedValueOnce({
        json: { first: 'Bonjour' },
        text: '{}',
        provider: 'gemini',
        model: 'test',
        usage: null,
      })
      .mockRejectedValue(new Error('network failure'));
    await runAiJobPass();
    const [stopped] = await sql`select status, input, result from ai_jobs where id = ${id}`;
    expect(stopped.status).toBe('failed');
    const [checkpoint] = await sql<{ checkpoint: { values: Record<string, string> } }[]>`
      select checkpoint from ai_job_checkpoints where job_id = ${id} and locale = 'fr'`;
    expect(checkpoint.checkpoint.values['["first"]']).toBe('Bonjour');
    expect(stopped.result.progress.stringsDone).toBe(1);
    const [partial] = await sql`select data from language_resources where code = 'fr'`;
    expect(partial.data).toEqual({ first: 'Bonjour' });
    const published = await app.inject({
      method: 'POST',
      url: '/api/admin/language-resources/fr/publish',
      headers: auth(adminToken),
    });
    expect(published.statusCode, published.body).toBe(200);
    const [publishedRow] =
      await sql`select version, published_version from language_resources where code = 'fr'`;
    expect(publishedRow.published_version).toBe(publishedRow.version);
    const visible = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${id}`,
      headers: auth(adminToken),
    });
    expect(visible.json().job.input).toBeUndefined();
    expect(visible.json().job.result.files).toBeUndefined();
    // Requeue the same persisted row, as startup recovery does after interruption.
    await sql`update ai_jobs set status = 'queued', attempts = 0 where id = ${id}`;
    mockedChat.mockClear().mockResolvedValue({
      json: { second: 'Suivant' },
      text: '{}',
      provider: 'gemini',
      model: 'test',
      usage: null,
    });
    await runAiJobPass();
    expect(mockedChat).toHaveBeenCalledTimes(1);
    expect(mockedChat.mock.calls[0][0].input).toMatchObject({ entries: { second: 'Next' } });
    const [draft] = await sql`select data from language_resources where code = 'fr'`;
    expect(draft.data).toEqual({ first: 'Bonjour', second: 'Suivant' });
  });

  it('uses text APIs only after the AI chain and scoped repairs are exhausted', async () => {
    const app = await getApp();
    mockedChat.mockRejectedValue(new Error('all ai providers failed: gemini: quota'));
    vi.mocked(translateTexts).mockClear();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy'], useAi: true },
    });
    const { jobId } = res.json() as { jobId: string };
    await sql`update ai_jobs set input = input || ${sql.json({ source: { greeting: 'Hello' } })} where id = ${jobId}`;
    await runAiJobPass();
    const status = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(adminToken),
    });
    expect(status.json().job.status).toBe('failed');
    expect(translateTexts).toHaveBeenCalled();
  });

  it('resumes a failed job unless Force regenerate starts fresh', async () => {
    const app = await getApp();
    await sql`update ai_jobs set status = 'done', finished_at = now()
      where purpose = 'translate.locales' and scope = ${config.jobScope}
        and status in ('queued', 'running')`;
    const [failed] = await sql<{ id: string }[]>`
      insert into ai_jobs (user_id, purpose, scope, status, input, attempts, max_attempts)
      values (${adminId}, 'translate.locales', ${config.jobScope}, 'failed',
        ${sql.json({
          locales: ['hy'],
          useAi: true,
          force: false,
          source: readEnglishLocale(),
        } as never)},
        5, 3)
      returning id`;
    vi.mocked(resolveTextTranslators).mockReturnValueOnce([
      { id: 'google', translate: vi.fn(async (texts: string[]) => texts) },
    ]);
    const resume = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy'], useAi: false, force: false },
    });
    expect(resume.statusCode).toBe(200);
    expect((resume.json() as { jobId: string }).jobId).toBe(failed.id);
    const [resumed] = await sql<
      { status: string; attempts: number; input: { useAi: boolean; force: boolean } }[]
    >`select status, attempts, input from ai_jobs where id = ${failed.id}`;
    expect(resumed.status).toBe('queued');
    expect(resumed.attempts).toBe(0);
    expect(resumed.input.useAi).toBe(false);
    expect(resumed.input.force).toBe(false);

    // Force regenerate starts a fresh job and does not carry the old checkpoint.
    await sql`update ai_jobs set status = 'failed' where id = ${failed.id}`;
    const fresh = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy'], useAi: true, force: true },
    });
    expect(fresh.statusCode).toBe(200);
    const freshId = (fresh.json() as { jobId: string }).jobId;
    expect(freshId).not.toBe(failed.id);
    const [freshRow] = await sql<
      { input: { force: boolean; useAi: boolean; localeCheckpoint?: unknown } }[]
    >`select input from ai_jobs where id = ${freshId}`;
    expect(freshRow.input.force).toBe(true);
    expect(freshRow.input.useAi).toBe(true);
    expect(freshRow.input.localeCheckpoint).toBeUndefined();
    await sql`delete from ai_jobs where id in ${sql([failed.id, freshId])}`;
  });
});
