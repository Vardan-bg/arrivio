import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const tx = vi.fn();
  const sql = Object.assign(vi.fn(), {
    json: (value: unknown) => value,
    begin: vi.fn(async (callback: (transaction: typeof tx) => unknown) => callback(tx)),
  });
  return { tx, sql };
});
vi.mock('../src/db', () => ({ sql: mocks.sql }));
vi.mock('../src/config', () => ({ config: { jobScope: 'unit', ai: {} } }));
vi.mock('../src/lib/ai', () => ({ aiChat: vi.fn() }));
vi.mock('../src/lib/locales', () => ({ saveLanguageResource: vi.fn() }));
vi.mock('../src/lib/orgs', () => ({ getOrgRole: vi.fn(), isAdmin: vi.fn() }));
vi.mock('../src/lib/tickets', () => ({ getStaffRole: vi.fn() }));
vi.mock('../src/lib/textTranslate', () => ({ translateTexts: vi.fn() }));
vi.mock('../src/lib/translate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/translate')>()),
  readEnglishLocale: () => ({ greeting: 'Hello' }),
}));

import { enqueueLocaleJob } from '../src/lib/aiJobs';

const queries: { text: string; values: unknown[] }[] = [];
let active: object[];
let failed: object[];
beforeEach(() => {
  queries.length = 0;
  active = [];
  failed = [];
  mocks.tx
    .mockReset()
    .mockImplementation(async (parts: TemplateStringsArray, ...values: unknown[]) => {
      const text = parts.join('?');
      queries.push({ text, values });
      if (text.includes("status in ('queued', 'running')")) return active;
      if (text.includes("status in ('failed', 'done')")) return failed;
      if (text.includes('insert into ai_jobs')) return [{ id: 'fresh', input: values.at(-1) }];
      if (text.includes('update ai_jobs')) return [{ id: values.at(-1), input: values[0] }];
      return [];
    });
});

const partial = () => ({
  id: 'failed',
  status: 'failed',
  input: {
    locales: ['zh-CN'],
    useAi: false,
    localeCheckpoint: {
      source: { greeting: 'Hello' },
      locales: { 'zh-CN': { values: { '["greeting"]': '你好' } } },
    },
  },
});

it('Force starts a fresh job without looking up old checkpoints', async () => {
  failed = [partial()];
  const job = await enqueueLocaleJob('admin', { locales: ['zh-CN'], useAi: false, force: true });
  expect(job.id).toBe('fresh');
  expect(job.input).toEqual({ locales: ['zh-CN'], useAi: false, force: true });
  expect(queries.some((query) => query.text.includes("status in ('failed', 'done')"))).toBe(false);
});

it('reuses a failed job with the same source and languages unless Force is checked', async () => {
  failed = [partial()];
  const job = await enqueueLocaleJob('admin', { locales: ['zh-CN'], useAi: true });
  expect(job.id).toBe('failed');
  expect(job.input).toMatchObject({ ...partial().input, useAi: true, force: false });
  expect(queries.some((query) => query.text.includes('attempts = 0'))).toBe(true);
  expect(queries.some((query) => query.text.includes('insert into ai_jobs'))).toBe(false);
});

it('starts fresh when English changed instead of resuming an obsolete source', async () => {
  const old = partial();
  old.input.localeCheckpoint.source.greeting = 'An old greeting';
  failed = [old];
  expect((await enqueueLocaleJob('admin', { locales: ['zh-CN'] })).id).toBe('fresh');
});

it('checks the active job before resuming any failed job', async () => {
  active = [{ id: 'active', input: { locales: ['zh-CN'], useAi: false, force: false } }];
  failed = [partial()];
  expect((await enqueueLocaleJob('admin', { locales: ['zh-CN'], useAi: false })).id).toBe('active');
  expect(queries).toHaveLength(2); // advisory lock, then active job
});

it('refuses a conflicting request instead of returning an unrelated job', async () => {
  active = [{ id: 'active', input: { locales: ['fr'], useAi: false } }];
  await expect(enqueueLocaleJob('admin', { locales: ['zh-CN'], force: true })).rejects.toThrow(
    'locale_translation_in_progress',
  );
  expect(queries).toHaveLength(2);
});

it('resumes the original checkpoint when retrying only a partial-done job errors', async () => {
  const done = {
    ...partial(),
    id: 'partial-done',
    status: 'done',
    result: { errors: { 'zh-CN': 'invalid translation' } },
  };
  done.input.locales = ['zh-CN', 'fr'];
  failed = [done];
  const job = await enqueueLocaleJob('admin', { locales: ['zh-CN'], useAi: true });
  expect(job.id).toBe('partial-done');
  expect(job.input).toMatchObject({
    locales: ['zh-CN'],
    localeCheckpoint: partial().input.localeCheckpoint,
    force: false,
  });
  expect(queries.some((query) => query.text.includes('insert into ai_jobs'))).toBe(false);
});

it('does not requeue a fully completed job for an ordinary generation request', async () => {
  failed = [{ ...partial(), id: 'complete', status: 'done', result: { files: { 'zh-CN': {} } } }];
  expect((await enqueueLocaleJob('admin', { locales: ['zh-CN'] })).id).toBe('fresh');
});
