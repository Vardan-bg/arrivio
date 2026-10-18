import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
  fixtureToken,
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
    ownerToken = fixtureToken(owner.email);
    orgId = await createOrg(ownerToken, 'Entity Org');
    ids.orgIds.push(orgId);
    const queue = await createQueue(orgId, owner.id, { name: 'Entity Queue' });
    queueId = queue.id;
    ids.queueIds.push(queueId);

    const other = await createUser(`ent-other-${Date.now()}@arrivio.test`);
    ids.userIds.push(other.id);
    otherToken = fixtureToken(other.email);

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
      }[]
    >`select name, ai_translated_at, ai_model, ai_content_hash, manual_edited_at
      from organization_translations where organization_id = ${orgId} and locale = 'hy'`;
    expect(row.name).toBe('AI Name');
    expect(row.ai_translated_at).not.toBeNull();
    expect(row.ai_model).toBe('gemini:test-model');
    expect(row.ai_content_hash).toBeTruthy();
    expect(row.manual_edited_at).toBeNull();

    const bundle = await app.inject({
      method: 'GET',
      url: `/api/orgs/${orgId}/translations`,
      headers: auth(ownerToken),
    });
    const body = bundle.json() as { translations: { locale: string; status: string }[] };
    const hy = body.translations.find((row) => row.locale === 'hy');
    expect(hy?.status).toBe('ai');
  });

  it('translates queue categories and preserves existing category translations', async () => {
    const [category] = await sql`insert into queue_assignments (queue_id, scope, name)
      values (${queueId}, 'queue', 'Quick checks') returning id`;
    try {
      const app = await getApp();
      const translate = async () => {
        const res = await app.inject({
          method: 'POST',
          url: `/api/queues/${queueId}/translations/ai`,
          headers: auth(ownerToken),
          payload: { locales: ['ru'] },
        });
        expect(res.statusCode).toBe(200);
        await runAiJobPass();
        const [job] = await sql`select status, error from ai_jobs where id = ${res.json().jobId}`;
        expect(job.error).toBeNull();
        expect(job.status).toBe('done');
      };
      await translate();
      const [row] = await sql`select name from queue_assignment_translations
        where assignment_id = ${category.id} and locale = 'ru'`;
      expect(row.name).toBe('AI Name');
      await sql`update queue_assignment_translations set name = 'Проверки'
        where assignment_id = ${category.id} and locale = 'ru'`;
      await translate();
      const [saved] = await sql`select name from queue_assignment_translations
        where assignment_id = ${category.id} and locale = 'ru'`;
      expect(saved.name).toBe('Проверки');
    } finally {
      await sql`delete from queue_assignments where id = ${category.id}`;
    }
  });

  it('generates draft-only translations without persisting them', async () => {
    const app = await getApp();
    // The job must translate the client's source snapshot, not the stored
    // canonical text (the editor may hold unsaved source edits).
    // Holder object: TS cannot track closure assignments on a plain `let`.
    const captured: { source: Record<string, unknown> | null } = { source: null };
    mockedChat.mockImplementationOnce(async ({ input }) => {
      captured.source = (input as { content: Record<string, unknown> }).content;
      return { json: AI_CONTENT, text: '{}', provider: 'gemini', model: 'test-model', usage: null };
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/ai`,
      headers: auth(ownerToken),
      payload: {
        locales: ['de'],
        draftOnly: true,
        source: { name: 'Unsaved Source', description: 'Draft', country_code: 'AM' },
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const jobId = (res.json() as { jobId: string }).jobId;
    await runAiJobPass();

    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(ownerToken),
    });
    const { job } = jobRes.json() as {
      job: {
        status: string;
        provider: string;
        result: { translations: Record<string, Record<string, unknown>> };
      };
    };
    expect(job.status).toBe('done');
    expect(job.provider).toBe('gemini');
    expect(captured.source?.name).toBe('Unsaved Source');
    const generated = job.result.translations.de;
    expect(generated.name).toBe('AI Name');
    expect(typeof generated.contentHash).toBe('string');

    // Nothing was written: the generated text is a draft until Save.
    const [row] = await sql`
      select name from organization_translations
      where organization_id = ${orgId} and locale = 'de'`;
    expect(row).toBeUndefined();

    await sql`delete from ai_jobs where id = ${jobId}`;
  });

  it('requires a source snapshot for draft-only jobs', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: ['de'], draftOnly: true },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'source_required' });
  });

  it('marks manual edits and clears the marker when the AI text is restored', async () => {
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
    expect(manualBody.translations.find((row) => row.locale === 'hy')?.status).toBe('manual');

    // The AI output hash stays as the comparison baseline for the row.
    const [edited] = await sql<
      { name: string; ai_content_hash: string | null; manual_edited_at: Date | null }[]
    >`select name, ai_content_hash, manual_edited_at from organization_translations
      where organization_id = ${orgId} and locale = 'hy'`;
    expect(edited.name).toBe('Ձեռքով թարգմանված');
    expect(edited.ai_content_hash).toBeTruthy();
    expect(edited.manual_edited_at).not.toBeNull();

    // Restoring the AI text via a save clears the manual marker (`ai` again):
    // the only field that had changed was the name.
    const restore = await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/hy`,
      headers: auth(ownerToken),
      payload: { name: 'AI Name' },
    });
    expect(restore.statusCode, restore.body).toBe(200);

    const restored = await app.inject({
      method: 'GET',
      url: `/api/orgs/${orgId}/translations`,
      headers: auth(ownerToken),
    });
    const restoredBody = restored.json() as {
      translations: { locale: string; status: string }[];
    };
    expect(restoredBody.translations.find((row) => row.locale === 'hy')?.status).toBe('ai');

    const [row] = await sql<{ manual_edited_at: Date | null }[]>`
      select manual_edited_at from organization_translations
      where organization_id = ${orgId} and locale = 'hy'`;
    expect(row.manual_edited_at).toBeNull();
  });

  it('apply mode (create-time) replaces rows unconditionally', async () => {
    const app = await getApp();
    // A manual row exists; the create-time path always writes (its only caller
    // runs on a fresh entity, and the editor no longer uses apply mode).
    await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/hy`,
      headers: auth(ownerToken),
      payload: { name: 'Ձեռքով' },
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: ['hy'] },
    });
    const jobId = (res.json() as { jobId: string }).jobId;
    await runAiJobPass();

    const [row] = await sql<{ name: string; manual_edited_at: Date | null }[]>`
      select name, manual_edited_at from organization_translations
      where organization_id = ${orgId} and locale = 'hy'`;
    expect(row.name).toBe('AI Name');
    expect(row.manual_edited_at).toBeNull();
    await sql`delete from ai_jobs where id = ${jobId}`;
  });

  it('batch save writes the canonical language and stamps AI origin together', async () => {
    const app = await getApp();
    // Generate a draft (nothing persisted), then confirm it with one batch
    // that also edits the canonical language — the editor's acceptance flow.
    const gen = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: ['it'], draftOnly: true, source: { name: 'Source' } },
    });
    const jobId = (gen.json() as { jobId: string }).jobId;
    await runAiJobPass();
    const jobRes = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs/${jobId}`,
      headers: auth(ownerToken),
    });
    const job = (
      jobRes.json() as {
        job: { result: { translations: Record<string, Record<string, unknown>> } };
      }
    ).job;
    const { contentHash, ...generatedContent } = job.result.translations.it as Record<
      string,
      string
    > & { contentHash: string };

    const batch = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/batch`,
      headers: auth(ownerToken),
      payload: {
        translations: [
          { locale: 'en', name: 'Batch Source' },
          { locale: 'it', ...generatedContent, aiJobId: jobId },
        ],
      },
    });
    expect(batch.statusCode, batch.body).toBe(200);

    const [canonical] = await sql<{ name: string }[]>`
      select name from organizations_with_content where id = ${orgId}`;
    expect(canonical.name).toBe('Batch Source');

    const [row] = await sql<
      {
        ai_translated_at: Date | null;
        ai_model: string | null;
        ai_content_hash: string | null;
        manual_edited_at: Date | null;
      }[]
    >`select ai_translated_at, ai_model, ai_content_hash, manual_edited_at
      from organization_translations where organization_id = ${orgId} and locale = 'it'`;
    expect(row.ai_translated_at).not.toBeNull();
    expect(row.ai_model).toBe('gemini:test-model');
    expect(row.ai_content_hash).toBe(contentHash);
    expect(row.manual_edited_at).toBeNull();

    const bundle = await app.inject({
      method: 'GET',
      url: `/api/orgs/${orgId}/translations`,
      headers: auth(ownerToken),
    });
    const bundleBody = bundle.json() as { translations: { locale: string; status: string }[] };
    expect(bundleBody.translations.find((t) => t.locale === 'it')?.status).toBe('ai');

    // Editing the generated text (same origin job) flips it to manual while
    // keeping the AI output hash as the comparison baseline.
    const edited = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/batch`,
      headers: auth(ownerToken),
      payload: { translations: [{ locale: 'it', name: 'My edit', aiJobId: jobId }] },
    });
    expect(edited.statusCode, edited.body).toBe(200);

    const [after] = await sql<
      { ai_content_hash: string | null; manual_edited_at: Date | null }[]
    >`select ai_content_hash, manual_edited_at
      from organization_translations where organization_id = ${orgId} and locale = 'it'`;
    expect(after.ai_content_hash).toBe(contentHash);
    expect(after.manual_edited_at).not.toBeNull();

    const editedBundle = await app.inject({
      method: 'GET',
      url: `/api/orgs/${orgId}/translations`,
      headers: auth(ownerToken),
    });
    const editedBody = editedBundle.json() as {
      translations: { locale: string; status: string }[];
    };
    expect(editedBody.translations.find((t) => t.locale === 'it')?.status).toBe('manual');

    await sql`delete from ai_jobs where id = ${jobId}`;
  });

  it('batch save is atomic: an invalid entry writes nothing', async () => {
    const app = await getApp();
    const [before] = await sql<{ name: string }[]>`
      select name from organization_translations
      where organization_id = ${orgId} and locale = 'hy'`;

    const unknownLocale = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/batch`,
      headers: auth(ownerToken),
      payload: {
        translations: [
          { locale: 'hy', name: 'Should not land' },
          { locale: 'zz-ZZ', name: 'Unknown' },
        ],
      },
    });
    expect(unknownLocale.statusCode).toBe(400);
    expect(unknownLocale.json()).toEqual({ error: 'unknown_locale' });

    const badOrigin = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/translations/batch`,
      headers: auth(ownerToken),
      payload: {
        translations: [
          { locale: 'hy', name: 'Should not land either' },
          { locale: 'it', name: 'x', aiJobId: '11111111-1111-1111-1111-111111111111' },
        ],
      },
    });
    expect(badOrigin.statusCode).toBe(400);
    expect(badOrigin.json()).toEqual({ error: 'invalid_ai_job' });

    const [after] = await sql<{ name: string }[]>`
      select name from organization_translations
      where organization_id = ${orgId} and locale = 'hy'`;
    expect(after.name).toBe(before.name);
  });

  it('translates entity content through the text APIs when configured', async () => {
    const app = await getApp();
    const [canon] = await sql<{ name: string; country: string; country_code: string }[]>`
      select name, country, country_code from organizations_with_content where id = ${orgId}`;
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

    // A draft-only job (the editor's generation) must not drive the banner: it
    // persists nothing, so "Translations generated…" keeps referring to the
    // last applying job.
    const draft = await app.inject({
      method: 'POST',
      url: `/api/queues/${queueId}/translations/ai`,
      headers: auth(ownerToken),
      payload: { locales: ['de'], draftOnly: true, source: { name: 'Draft source' } },
    });
    expect(draft.statusCode, draft.body).toBe(200);
    const draftJobId = (draft.json() as { jobId: string }).jobId;
    const stillMarker = await app.inject({
      method: 'GET',
      url: `/api/ai/jobs?entity=queue&id=${queueId}`,
      headers: auth(ownerToken),
    });
    expect((stillMarker.json() as { job: { id: string } }).job.id).toBe(jobId);

    // Leave no queued job behind for later files in this worker.
    await sql`delete from ai_jobs where id in ${sql([jobId, draftJobId])}`;
  });
});
