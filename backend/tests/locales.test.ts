import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { config } from '../src/config';
import { sql } from '../src/db';
import { refreshManifest } from '../src/lib/locales';
import {
  auth,
  closeApp,
  createUser,
  getApp,
  fixtureToken,
  restoreLanguageResources,
  snapshotLanguageResources,
  type LanguageResourceSnapshot,
} from './helpers';

const stamp = Date.now();
const adminEmail = `loc-admin-${stamp}@attndio.test`;
const userEmail = `loc-user-${stamp}@attndio.test`;
const CODE = 'hy';

let app: Awaited<ReturnType<typeof getApp>>;
let adminToken = '';
let userToken = '';
let version = '';
let draftsBefore: LanguageResourceSnapshot[] = [];
const userIds: string[] = [];

async function publicLocales(): Promise<Response> {
  return fetch(`${config.supabaseUrl}/storage/v1/object/public/locales/manifest.json`);
}

beforeAll(async () => {
  app = await getApp();
  // This suite overwrites the real draft for CODE and publishes a test
  // version to public Storage; capture the row so it can be put back.
  draftsBefore = await snapshotLanguageResources([CODE]);

  const admin = await createUser(adminEmail);
  userIds.push(admin.id);
  await sql`update profiles set is_admin = true where id = ${admin.id}`;
  adminToken = fixtureToken(adminEmail);

  const user = await createUser(userEmail);
  userIds.push(user.id);
  userToken = fixtureToken(userEmail);
});

afterAll(async () => {
  await restoreLanguageResources([CODE], draftsBefore);
  // Point the published manifest back at the restored rows (the test language
  // must not linger in Storage — the export set reads it).
  await refreshManifest().catch(() => {});
  if (userIds.length) await sql`delete from auth.users where id in ${sql(userIds)}`;
  await closeApp();
});

describe('UI locale publishing', () => {
  it('rejects non-admins and unknown languages', async () => {
    const forbidden = await app.inject({
      method: 'PUT',
      url: `/api/admin/language-resources/${CODE}`,
      headers: auth(userToken),
      payload: { resources: { common: { save: 'x' } } },
    });
    expect(forbidden.statusCode).toBe(403);

    const unknown = await app.inject({
      method: 'PUT',
      url: '/api/admin/language-resources/nope',
      headers: auth(adminToken),
      payload: { resources: { common: {} } },
    });
    expect(unknown.statusCode).toBe(404);

    const bad = await app.inject({
      method: 'PUT',
      url: `/api/admin/language-resources/${CODE}`,
      headers: auth(adminToken),
      payload: { resources: 'not-an-object' },
    });
    expect(bad.statusCode).toBe(400);
  });

  it('saves the generated locale JSON as the PG source', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/api/admin/language-resources/${CODE}`,
      headers: auth(adminToken),
      payload: { resources: { common: { save: 'Պահել' }, greeting: 'Բարև' } },
    });
    expect(res.statusCode, res.body).toBe(200);
    version = (res.json() as { version: string }).version;
    expect(version).toMatch(/^[0-9a-f]{16}$/);

    const [row] = await sql<{ data: { greeting: string }; version: string }[]>`
      select data, version from language_resources where code = ${CODE}`;
    expect(row.version).toBe(version);
    expect(row.data.greeting).toBe('Բարև');

    // The draft alone must not reach the app: the manifest advertises only
    // published rows (a draft's file was never uploaded → 404 → English).
    const manifestRes = await publicLocales();
    if (manifestRes.status === 404) return;
    const manifest = (await manifestRes.json()) as {
      languages?: Record<string, { version: string }>;
    };
    expect(manifest.languages?.[CODE]?.version).not.toBe(version);
  });

  it('publishes the versioned file + manifest to Storage (public)', async () => {
    const publish = await app.inject({
      method: 'POST',
      url: `/api/admin/language-resources/${CODE}/publish`,
      headers: auth(adminToken),
    });
    expect(publish.statusCode, publish.body).toBe(200);

    const file = await fetch(
      `${config.supabaseUrl}/storage/v1/object/public/locales/${CODE}.${version}.json`,
    );
    expect(file.status).toBe(200);
    const data = (await file.json()) as { greeting: string };
    expect(data.greeting).toBe('Բարև');

    const manifest = await publicLocales();
    expect(manifest.status).toBe(200);
    const body = (await manifest.json()) as {
      version: string;
      languages: Record<string, { version: string; file: string }>;
    };
    expect(body.languages[CODE]?.version).toBe(version);
    expect(body.languages[CODE]?.file).toBe(`${CODE}.${version}.json`);
  });

  it('reports draft vs published state (server-backed list)', async () => {
    const list = await app.inject({
      method: 'GET',
      url: '/api/admin/language-resources',
      headers: auth(adminToken),
    });
    expect(list.statusCode, list.body).toBe(200);
    const { resources } = list.json() as {
      resources: {
        code: string;
        version: string;
        publishedVersion: string | null;
        translated?: number;
        total?: number;
      }[];
    };
    const row = resources.find((r) => r.code === CODE);
    expect(row?.version).toBe(version);
    // Published by the previous test: versions match → UI shows "Published".
    expect(row?.publishedVersion).toBe(version);
    // The list reports the stored counter, not a re-count of `data`.
    const [counted] = await sql<{ translated_count: number }[]>`
      select translated_count from language_resources where code = ${CODE}`;
    expect(row?.translated).toBe(counted.translated_count);
    expect(row?.total).toBeGreaterThan(0);

    const one = await app.inject({
      method: 'GET',
      url: `/api/admin/language-resources/${CODE}`,
      headers: auth(adminToken),
    });
    expect(one.statusCode).toBe(200);
    const body = one.json() as { resource: { data: { greeting: string } } };
    expect(body.resource.data.greeting).toBe('Բարև');

    const forbidden = await app.inject({
      method: 'GET',
      url: '/api/admin/language-resources',
      headers: auth(userToken),
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('serves rejected candidates and manual sources for the Fix dialog', async () => {
    // The draft at this point holds common.save + greeting only, so
    // common.loading is missing and eligible for the failed list.
    const jobId = '22222222-2222-4222-8222-222222222222';
    await sql`
      insert into ai_jobs (id, user_id, purpose, scope, status, input, result)
      values (${jobId}, ${userIds[0]}, 'translate.locales', 'test', 'failed',
        ${sql.json({ locales: ['hy'] })},
        ${sql.json({
          progress: {
            failures: {
              hy: {
                'common.loading': {
                  category: 'untranslated',
                  issue: 'untranslated Latin words: loading',
                  previous: 'loading բացել',
                  attempts: 3,
                },
                // A failure for a key that is no longer missing must be
                // filtered out of the dialog list.
                'common.save': { category: 'script', issue: 'stale' },
              },
            },
          },
        })})`;
    await sql`
      insert into locale_translation_cache
        (locale, context_key, source_hash, source_text, translated_text, provider, model)
      values ('hy', 'common.save', 'test-hash', 'Save', 'Պահպանված', 'manual', null)`;
    try {
      const res = await app.inject({
        method: 'GET',
        url: `/api/admin/language-resources/${CODE}`,
        headers: auth(adminToken),
      });
      expect(res.statusCode, res.body).toBe(200);
      const body = res.json() as {
        manual: { key: string; value: string; source: string }[];
        failed: { key: string; issue: string; previous: string }[];
      };
      expect(body.manual).toHaveLength(1);
      expect(body.manual[0].key).toBe('common.save');
      expect(body.manual[0].source).toBe('Save');
      expect(typeof body.manual[0].value).toBe('string');
      expect(body.failed).toEqual([
        {
          key: 'common.loading',
          issue: 'untranslated Latin words: loading',
          previous: 'loading բացել',
        },
      ]);
    } finally {
      await sql`delete from ai_jobs where id = ${jobId}`;
      await sql`delete from locale_translation_cache where locale = 'hy' and provider = 'manual'`;
    }
  });

  it('publishes the selected stored languages', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/language-resources/publish-all',
      headers: auth(adminToken),
      payload: { codes: [CODE] },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as { codes: string[] }).codes).toEqual([CODE]);
  });

  it('refuses to disable the default language', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/admin/languages/en',
      headers: auth(adminToken),
      payload: { enabled: false },
    });
    expect(res.statusCode, res.body).toBe(400);
    expect((res.json() as { error: string }).error).toBe('cannot_disable_default_language');
  });

  it('enables, disables, and unpublishes a language through the admin API', async () => {
    const [before] = await sql<{ enabled: boolean }[]>`
      select enabled from languages where code = ${CODE}`;
    try {
      const disable = await app.inject({
        method: 'PATCH',
        url: `/api/admin/languages/${CODE}`,
        headers: auth(adminToken),
        payload: { enabled: false },
      });
      expect(disable.statusCode, disable.body).toBe(200);

      const publish = await app.inject({
        method: 'POST',
        url: `/api/admin/language-resources/${CODE}/publish`,
        headers: auth(adminToken),
      });
      expect(publish.statusCode, publish.body).toBe(409);
      expect((publish.json() as { error: string }).error).toBe('language_disabled');

      let manifest = (await (await publicLocales()).json()) as {
        languages: Record<string, unknown>;
      };
      expect(manifest.languages[CODE]).toBeUndefined();

      const enable = await app.inject({
        method: 'PATCH',
        url: `/api/admin/languages/${CODE}`,
        headers: auth(adminToken),
        payload: { enabled: true },
      });
      expect(enable.statusCode, enable.body).toBe(200);
      manifest = (await (await publicLocales()).json()) as {
        languages: Record<string, unknown>;
      };
      expect(manifest.languages[CODE]).toBeDefined();

      const unpublish = await app.inject({
        method: 'POST',
        url: `/api/admin/language-resources/${CODE}/unpublish`,
        headers: auth(adminToken),
      });
      expect(unpublish.statusCode, unpublish.body).toBe(200);
      const [row] = await sql<{ published_version: string | null }[]>`
        select published_version from language_resources where code = ${CODE}`;
      expect(row.published_version).toBeNull();
      manifest = (await (await publicLocales()).json()) as {
        languages: Record<string, unknown>;
      };
      expect(manifest.languages[CODE]).toBeUndefined();
    } finally {
      await sql`update languages set enabled = ${before.enabled} where code = ${CODE}`;
      await refreshManifest().catch(() => {});
    }
  });
});
