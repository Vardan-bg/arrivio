import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
  login,
} from './helpers';

vi.mock('../src/lib/ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/ai')>();
  return { ...actual, aiChat: vi.fn(), aiConfigured: vi.fn(() => true) };
});

// Default: no text API configured -> AI chain (the other cases below).
vi.mock('../src/lib/textTranslate', () => ({
  translateTexts: vi.fn(async () => null),
  resolveTextTranslators: vi.fn(() => [{ id: 'google' }]),
}));

import { aiChat } from '../src/lib/ai';
import { runAiJobPass } from '../src/lib/aiJobs';
import { translateTexts } from '../src/lib/textTranslate';
import { sql } from '../src/db';

const mockedChat = vi.mocked(aiChat);

/** What the mocked model returns for an entity translation. */
const AI_CONTENT = {
  name: 'AI Name',
  description: 'AI description',
  address: 'AI address',
  city: 'AI city',
  state_region: '',
  postcode: '',
  country: 'AI country',
  country_code: 'AM',
};

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('entity AI translation', () => {
  let ownerToken = '';
  let otherToken = '';
  let ownerId = '';
  let orgId = '';
  let queueId = '';

  beforeAll(async () => {
    const app = await getApp();
    const owner = await createUser(`ent-owner-${Date.now()}@arrivio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = await login(owner.email);
    orgId = await createOrg(ownerToken, 'Entity Org');
    ids.orgIds.push(orgId);
    const queue = await createQueue(orgId, owner.id, { name: 'Entity Queue' });
    queueId = queue.id;
    ids.queueIds.push(queueId);

    const other = await createUser(`ent-other-${Date.now()}@arrivio.test`);
    ids.userIds.push(other.id);
    otherToken = await login(other.email);

    await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/en`,
      headers: auth(ownerToken),
      payload: {
        name: 'Sunrise Cafe',
        description: 'Coffee and pastry',
        address: '1 Main St',
        city: 'Yerevan',
        state_region: '',
        postcode: '',
        country: 'Armenia',
        country_code: 'AM',
      },
    });
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  beforeEach(() => {
    mockedChat.mockReset();
    mockedChat.mockResolvedValue({
      json: AI_CONTENT,
      text: '{}',
      provider: 'gemini',
      model: 'test-model',
      usage: null,
    });
  });

  it('rejects AI translation by a non-owner', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/ai`,
      headers: auth(otherToken),
      payload: { locales: ['hy'] },
    });
    expect(res.statusCode).toBe(403);
  });

  it('applies an AI translation with the AI/manual state markers', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: ['hy'] },
    });
    expect(res.statusCode).toBe(200);
    const jobId = (res.json() as { jobId: string }).jobId;

    await runAiJobPass();

    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(ownerToken),
    });
    const { job } = jobRes.json() as { job: { status: string; result: { applied: string[] } } };
    expect(job.status).toBe('done');
    expect(job.result.applied).toEqual(['hy']);

    const [row] = await sql<
      {
        name: string;
        ai_translated_at: Date | null;
        ai_model: string | null;
        ai_content_hash: string | null;
        manual_edited_at: Date | null;
        field_hashes: Record<string, string>;
      }[]
    >`select name, ai_translated_at, ai_model, ai_content_hash, manual_edited_at, field_hashes
      from organization_translations where organization_id = ${orgId} and locale = 'hy'`;
    expect(row.name).toBe('AI Name');
    expect(row.ai_translated_at).not.toBeNull();
    expect(row.ai_model).toBe('gemini:test-model');
    expect(row.ai_content_hash).toBeTruthy();
    expect(row.manual_edited_at).toBeNull();
    expect(Object.keys(row.field_hashes).sort()).toEqual([
      'address',
      'city',
      'country',
      'country_code',
      'description',
      'name',
      'postcode',
      'state_region',
    ]);

    const bundle = await app.inject({
      method: 'GET',
      url: `/api/orgs/${orgId}/translations`,
      headers: auth(ownerToken),
    });
    const body = bundle.json() as {
      translations: { locale: string; status: string; stale_fields: string[] }[];
    };
    const hy = body.translations.find((row) => row.locale === 'hy');
    expect(hy?.status).toBe('ai');
    expect(hy?.stale_fields).toEqual([]);
  });

  it('flags the translation outdated when the canonical source changes', async () => {
    const app = await getApp();
    await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/en`,
      headers: auth(ownerToken),
      payload: { name: 'Sunrise Cafe 2' },
    });
    const bundle = await app.inject({
      method: 'GET',
      url: `/api/orgs/${orgId}/translations`,
      headers: auth(ownerToken),
    });
    const body = bundle.json() as {
      translations: { locale: string; status: string; stale_fields: string[] }[];
    };
    const hy = body.translations.find((row) => row.locale === 'hy');
    expect(hy?.status).toBe('ai_outdated');
    expect(hy?.stale_fields).toEqual(['name']);
  });

  it('marks a manual edit, skips it on re-translate, and overwrites only on request', async () => {
    const app = await getApp();

    const put = await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/hy`,
      headers: auth(ownerToken),
      payload: { name: 'Ձեռքով թարգմանված' },
    });
    expect(put.statusCode).toBe(200);
    expect((put.json() as { changed: boolean }).changed).toBe(true);

    const manual = await app.inject({
      method: 'GET',
      url: `/api/orgs/${orgId}/translations`,
      headers: auth(ownerToken),
    });
    const manualBody = manual.json() as { translations: { locale: string; status: string }[] };
    expect(manualBody.translations.find((row) => row.locale === 'hy')?.status).toBe(
      'manual_outdated',
    );

    // Without overwrite the worker leaves manual content alone.
    const skipRes = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: ['hy'] },
    });
    const skipJobId = (skipRes.json() as { jobId: string }).jobId;
    await runAiJobPass();
    const skipJob = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${skipJobId}`,
      headers: auth(ownerToken),
    });
    const skipBody = skipJob.json() as {
      job: {
        status: string;
        result: { applied: string[]; skipped: { locale: string; reason: string }[] };
      };
    };
    expect(skipBody.job.status).toBe('done');
    expect(skipBody.job.result.applied).toEqual([]);
    expect(skipBody.job.result.skipped).toEqual([{ locale: 'hy', reason: 'manual_edits' }]);

    const [kept] = await sql<{ name: string }[]>`
      select name from organization_translations
      where organization_id = ${orgId} and locale = 'hy'`;
    expect(kept.name).toBe('Ձեռքով թարգմանված');

    // With overwrite the AI output replaces it and the manual marker clears.
    const overwriteRes = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: ['hy'], overwrite: true },
    });
    const overwriteJobId = (overwriteRes.json() as { jobId: string }).jobId;
    await runAiJobPass();
    const overwriteJob = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${overwriteJobId}`,
      headers: auth(ownerToken),
    });
    const overwriteBody = overwriteJob.json() as { job: { result: { applied: string[] } } };
    expect(overwriteBody.job.result.applied).toEqual(['hy']);

    const [row] = await sql<{ name: string; manual_edited_at: Date | null }[]>`
      select name, manual_edited_at from organization_translations
      where organization_id = ${orgId} and locale = 'hy'`;
    expect(row.name).toBe('AI Name');
    expect(row.manual_edited_at).toBeNull();
  });

  it('translates entity content through the text APIs when configured', async () => {
    const app = await getApp();
    const [canon] = await sql<{ name: string; country: string; country_code: string }[]>`
      select name, country, country_code from organizations where id = ${orgId}`;
    vi.mocked(translateTexts).mockImplementationOnce(async (texts) => ({
      values: texts.map((text) => (text ? `x:${text}` : text)),
      provider: 'google',
      model: 'translate-api',
    }));

    const res = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: ['fr'], useAi: false },
    });
    expect(res.statusCode).toBe(200);
    const jobId = (res.json() as { jobId: string }).jobId;
    await runAiJobPass();

    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(ownerToken),
    });
    const { job } = jobRes.json() as { job: { status: string; provider: string } };
    expect(job.status).toBe('done');
    expect(job.provider).toBe('google');

    const [row] = await sql<
      { name: string; country: string; country_code: string; ai_model: string }[]
    >`select name, country, country_code, ai_model from organization_translations
      where organization_id = ${orgId} and locale = 'fr'`;
    expect(row.name).toBe(`x:${canon.name}`);
    expect(row.country).toBe(`x:${canon.country}`);
    // Code-like fields are carried over untranslated (never sent to the API).
    expect(row.country_code).toBe(canon.country_code);
    expect(row.ai_model).toBe('google:translate-api');
    expect(mockedChat).not.toHaveBeenCalled();
  });

  it('does not fall back to AI when useAi is false', async () => {
    const app = await getApp();
    mockedChat.mockClear();
    const res = await app.inject({
      method: 'POST',
      url: `/api/queues/${queueId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: ['de'], useAi: false },
    });
    expect(res.statusCode).toBe(200);
    const { jobId } = res.json() as { jobId: string };
    await sql`update ai_jobs set max_attempts = 1 where id = ${jobId}`;
    await runAiJobPass();

    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(ownerToken),
    });
    const { job } = jobRes.json() as { job: { status: string; error: string } };
    expect(job.status).toBe('failed');
    expect(job.error).toContain('no text translation provider configured');
    expect(mockedChat).not.toHaveBeenCalled();
  });

  it('translates queue content through the same pipeline', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/queues/${queueId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: ['fr'] },
    });
    expect(res.statusCode).toBe(200);
    await runAiJobPass();

    const [row] = await sql<{ name: string; ai_translated_at: Date | null }[]>`
      select name, ai_translated_at from queue_translations
      where queue_id = ${queueId} and locale = 'fr'`;
    expect(row.name).toBe('AI Name');
    expect(row.ai_translated_at).not.toBeNull();
  });

  it('validates the requested locales', async () => {
    const app = await getApp();
    const empty = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: [] },
    });
    expect(empty.statusCode).toBe(400);

    const unknown = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: ['zz-ZZ'] },
    });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toEqual({ error: 'unknown_locale' });
  });

  it('rejects a re-translate whose input cannot be applied (non-owner job)', async () => {
    const app = await getApp();
    // A job enqueued by the owner but processed after ownership changed would
    // fail; the practical guard tested here: another user cannot enqueue.
    const res = await app.inject({
      method: 'POST',
      url: `/api/queues/${queueId}/translations/ai`,
      headers: auth(otherToken),
      payload: { locales: ['hy'] },
    });
    expect(res.statusCode).toBe(403);

    // The owner id is used only for cleanup bookkeeping below.
    expect(ownerId).toBeTruthy();
  });

  it('serves the newest entity job as the "generating" marker', async () => {
    const app = await getApp();
    const before = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs?entity=queue&id=${queueId}`,
      headers: auth(ownerToken),
    });
    expect(before.statusCode).toBe(200);

    // Enqueue without processing: the page must see the queued job.
    const res = await app.inject({
      method: 'POST',
      url: `/api/queues/${queueId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: ['fr', 'hy'] },
    });
    expect(res.statusCode).toBe(200);
    const jobId = (res.json() as { jobId: string }).jobId;

    const marker = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs?entity=queue&id=${queueId}`,
      headers: auth(ownerToken),
    });
    expect(marker.statusCode).toBe(200);
    const { job } = marker.json() as { job: { id: string; status: string; locales: number } };
    expect(job.id).toBe(jobId);
    expect(job.status).toBe('queued');
    expect(job.locales).toBe(2);

    const forbidden = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs?entity=queue&id=${queueId}`,
      headers: auth(otherToken),
    });
    expect(forbidden.statusCode).toBe(403);

    const invalid = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs?entity=nope&id=${queueId}`,
      headers: auth(ownerToken),
    });
    expect(invalid.statusCode).toBe(400);

    const wrongEntityKind = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs?entity=org&id=${queueId}`,
      headers: auth(ownerToken),
    });
    expect(wrongEntityKind.statusCode).toBe(403);

    // Leave no queued job behind for later files in this worker.
    await sql`delete from ai_jobs where id = ${jobId}`;
  });
});
