import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  auth,
  cleanupFixture,
  closeApp,
  createUser,
  fixtureToken,
  getApp,
  restoreLanguageResources,
  snapshotLanguageResources,
  type LanguageResourceSnapshot,
} from './helpers';
import { sql } from '../src/db';
import { saveLanguageResource } from '../src/lib/locales';
import {
  flattenLocale,
  isTranslatableLeaf,
  pathString,
  readEnglishLocale,
} from '../src/lib/translate';

const CODE = `xx-${Date.now().toString(36)}`;
const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
let adminToken = '';
let token = '';
let draftsBefore: LanguageResourceSnapshot[] = [];
/** A real translatable source key and its English text. */
const sourceLeaf = flattenLocale(readEnglishLocale())
  .filter((leaf) => typeof leaf.value === 'string' && leaf.value.trim().length > 0)
  .find((leaf) => !leaf.value.includes('{{'))!;
const KEY = pathString(sourceLeaf.path);

beforeAll(async () => {
  await getApp();
  const admin = await createUser(`le-admin-${Date.now()}@attndio.test`);
  ids.userIds.push(admin.id);
  await sql`update profiles set is_admin = true where id = ${admin.id}`;
  adminToken = fixtureToken(admin.email);
  const user = await createUser(`le-user-${Date.now()}@attndio.test`);
  ids.userIds.push(user.id);
  token = fixtureToken(user.email);
  draftsBefore = await snapshotLanguageResources([CODE]);
  await sql`
    insert into languages (code, english_name, native_name)
    values (${CODE}, 'Test Language', 'Test Language')`;
});

afterAll(async () => {
  await sql`delete from locale_translation_cache where locale = ${CODE}`;
  await sql`delete from language_resources where code = ${CODE}`;
  await sql`delete from languages where code = ${CODE}`;
  await restoreLanguageResources([CODE], draftsBefore);
  await cleanupFixture(ids);
  await closeApp();
});

const put = (code: string, body: Record<string, unknown>, useToken = adminToken) =>
  getApp().then((app) =>
    app.inject({
      method: 'PUT',
      url: `/api/admin/language-resources/${code}/entry`,
      headers: auth(useToken),
      payload: body,
    }),
  );

const del = (code: string, body: Record<string, unknown>, useToken = adminToken) =>
  getApp().then((app) =>
    app.inject({
      method: 'DELETE',
      url: `/api/admin/language-resources/${code}/entry`,
      headers: auth(useToken),
      payload: body,
    }),
  );

const getData = (code: string, useToken = adminToken) =>
  getApp().then((app) =>
    app.inject({
      method: 'GET',
      url: `/api/admin/language-resources/${code}`,
      headers: auth(useToken),
    }),
  );

describe('manual language entry fix', () => {
  it('rejects non-admins and unknown inputs', async () => {
    expect((await put(CODE, { key: KEY, value: 'x' }, token)).statusCode).toBe(403);
    expect((await put(CODE, { key: '', value: 'x' })).statusCode).toBe(400);
    expect((await put(CODE, { key: KEY, value: '  ' })).statusCode).toBe(400);
    expect((await put('nope', { key: KEY, value: 'x' })).statusCode).toBe(404);
    expect((await put(CODE, { key: 'not.a.real.key.path', value: 'x' })).statusCode).toBe(400);
  });

  it('rejects translations that break the cache guards, with the issue', async () => {
    const [withPlaceholder] = flattenLocale(readEnglishLocale()).filter(
      (leaf) => typeof leaf.value === 'string' && leaf.value.includes('{{'),
    );
    const bad = await put(CODE, {
      key: pathString(withPlaceholder.path),
      value: 'sin marcador',
    });
    expect(bad.statusCode).toBe(400);
    expect((bad.json() as { error: string }).error).toBe('invalid_translation');
    expect((bad.json() as { issue: string }).issue).toBe('changed placeholders');
  });

  it('reports a script-guard finding as overridable and saves with allowIssues', async () => {
    // The override needs a locale the guard actually checks (LOCALE_SCRIPTS),
    // so this case uses the real `uk` language; its draft/cache are snapshotted
    // and restored around the test.
    const before = await snapshotLanguageResources(['uk']);
    const key = KEY;
    const value = 'Тестовий переклад Zebra';
    try {
      const rejected = await put('uk', { key, value });
      expect(rejected.statusCode).toBe(400);
      const body = rejected.json() as { error: string; issue: string; overridable?: boolean };
      expect(body.error).toBe('invalid_translation');
      expect(body.issue).toContain('untranslated Latin words');
      expect(body.overridable).toBe(true);

      const saved = await put('uk', { key, value, allowIssues: true });
      expect(saved.statusCode).toBe(200);

      const [cache] = await sql<{ provider: string | null; translated_text: string }[]>`
        select provider, translated_text from locale_translation_cache
        where locale = 'uk' and context_key = ${key}`;
      expect(cache?.provider).toBe('manual');
      expect(cache?.translated_text).toBe(value);

      // Cleanup: the DELETE route purges draft leaf + cache row.
      expect((await del('uk', { key })).statusCode).toBe(200);
    } finally {
      await sql`delete from locale_translation_cache where locale = 'uk' and context_key = ${key}`;
      await restoreLanguageResources(['uk'], before);
    }
  });

  it('never lets allowIssues bypass the placeholder guard', async () => {
    const [withPlaceholder] = flattenLocale(readEnglishLocale()).filter(
      (leaf) => typeof leaf.value === 'string' && leaf.value.includes('{{'),
    );
    const res = await put(CODE, {
      key: pathString(withPlaceholder.path),
      value: 'sin marcador',
      allowIssues: true,
    });
    expect(res.statusCode).toBe(400);
    expect((res.json() as { issue: string }).issue).toBe('changed placeholders');
    expect((res.json() as { overridable?: boolean }).overridable).toBeUndefined();
  });

  it('creates a sparse draft, counts it, and records a manual cache entry', async () => {
    const res = await put(CODE, { key: KEY, value: 'Тестовый перевод' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { translated: number; total: number };
    expect(body.total).toBeGreaterThan(2000);
    expect(body.translated).toBe(1);

    const [row] = await sql<{ version: string; data: Record<string, unknown> }[]>`
      select version, data from language_resources where code = ${CODE}`;
    expect(row).toBeTruthy();
    // Sparse draft: only the fixed key is present.
    const keys = flattenLocale(row.data as never).map((leaf) => pathString(leaf.path));
    expect(keys).toEqual([KEY]);

    const [cache] = await sql<{ provider: string | null; translated_text: string }[]>`
      select provider, translated_text from locale_translation_cache
      where locale = ${CODE}`;
    expect(cache?.provider).toBe('manual');
    expect(cache?.translated_text).toBe('Тестовый перевод');
  });

  it('manager list reads the stored count instead of every draft JSON', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/language-resources',
      headers: auth(adminToken),
    });
    expect(res.statusCode, res.body).toBe(200);
    const { resources } = res.json() as {
      resources: { code: string; translated?: number; total?: number }[];
    };
    const row = resources.find((candidate) => candidate.code === CODE);
    // The sparse draft above holds exactly one real source key; the list reads
    // `language_resources.translated_count` (no `data` fetch).
    expect(row?.translated).toBe(1);
    expect(row?.total).toBeGreaterThan(2000);
  });

  it('overwrites an existing draft key and bumps the version', async () => {
    const first = await sql<{ version: string }[]>`
      select version from language_resources where code = ${CODE}`;
    const res = await put(CODE, { key: KEY, value: 'Исправлено вручную' });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { translated: number }).translated).toBe(1);
    const second = await sql<{ version: string; data: Record<string, unknown> }[]>`
      select version, data from language_resources where code = ${CODE}`;
    expect(second[0].version).not.toBe(first[0].version);
    const value = flattenLocale(second[0].data as never).find(
      (leaf) => pathString(leaf.path) === KEY,
    )?.value;
    expect(value).toBe('Исправлено вручную');
  });

  it('serves the Fix-dialog payload from the same source as the manager counts', async () => {
    const anon = await getData(CODE, '');
    expect(anon.statusCode).toBe(401);
    expect((await getData(CODE, token)).statusCode).toBe(403);

    const res = await getData(CODE);
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      resource: { data: Record<string, unknown> };
      missing: { key: string; source: string }[];
      manual: { key: string; value: string }[];
      translated: number;
      total: number;
    };
    expect(body.total).toBeGreaterThan(2000);
    expect(body.translated).toBe(1);
    // The fixed key is saved, everything else is missing with its English source.
    expect(body.manual).toEqual([{ key: KEY, value: 'Исправлено вручную', source: sourceLeaf.value }]);
    expect(body.missing.some((entry) => entry.key === KEY)).toBe(false);
    const missingLeaf = body.missing[0];
    const source = flattenLocale(readEnglishLocale()).find(
      (leaf) => pathString(leaf.path) === missingLeaf.key,
    );
    expect(missingLeaf.source).toBe(source?.value);
  });

  it('returns a full missing list when no draft exists yet', async () => {
    const empty = `le-empty-${Date.now().toString(36)}`;
    await sql`
      insert into languages (code, english_name, native_name)
      values (${empty}, 'Empty', 'Empty')`;
    try {
      const res = await getData(empty);
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        resource: null;
        missing: unknown[];
        manual: unknown[];
        translated: number;
        total: number;
      };
      expect(body.resource).toBeNull();
      expect(body.manual).toEqual([]);
      expect(body.translated).toBe(0);
      expect(body.total).toBeGreaterThan(2000);
      expect(body.missing.length).toBe(body.total);
    } finally {
      await sql`delete from languages where code = ${empty}`;
    }
  });

  it('deleting an entry removes the draft leaf and purges the cache row', async () => {
    const forbidden = await del(CODE, { key: KEY }, token);
    expect(forbidden.statusCode).toBe(403);
    expect((await del(CODE, { key: 'not.a.real.key.path' })).statusCode).toBe(400);
    expect((await del('nope', { key: KEY })).statusCode).toBe(404);

    const res = await del(CODE, { key: KEY });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { translated: number; total: number };
    expect(body.translated).toBe(0);
    expect(body.total).toBeGreaterThan(2000);

    const [row] = await sql<{ data: Record<string, unknown> }[]>`
      select data from language_resources where code = ${CODE}`;
    expect(flattenLocale(row.data as never).map((leaf) => pathString(leaf.path))).toEqual([]);
    const cache = await sql`select 1 from locale_translation_cache where locale = ${CODE}`;
    expect(cache.length).toBe(0);

    // Idempotent: deleting again is a no-op, not an error.
    const again = await del(CODE, { key: KEY });
    expect(again.statusCode).toBe(200);
    expect((again.json() as { translated: number }).translated).toBe(0);

    // The un-fixed key is missing again.
    const data = await getData(CODE);
    expect(
      (data.json() as { missing: { key: string }[] }).missing.some((entry) => entry.key === KEY),
    ).toBe(true);
  });

  it('reports an English key added after the draft was generated', async () => {
    // A draft translated from an older source: every translatable key except
    // one. This is what the live panel sees after new UI strings are shipped.
    const source = readEnglishLocale();
    const translatable = flattenLocale(source).filter(isTranslatableLeaf);
    const added = translatable[translatable.length - 1];
    const draft = structuredClone(source) as Record<string, unknown>;
    let current: Record<string, unknown> = draft;
    for (const segment of added.path.slice(0, -1)) {
      current = current[segment] as Record<string, unknown>;
    }
    delete current[added.path[added.path.length - 1]];
    await saveLanguageResource(CODE, draft, null);

    const app = await getApp();
    const list = await app.inject({
      method: 'GET',
      url: '/api/admin/language-resources',
      headers: auth(adminToken),
    });
    const row = (list.json() as { resources: { code: string; translated: number; total: number }[] })
      .resources.find((candidate) => candidate.code === CODE);
    expect(row).toBeTruthy();
    expect(row!.translated).toBe(row!.total - 1);

    const detail = await getData(CODE);
    const body = detail.json() as { missing: { key: string; source: string }[]; total: number };
    expect(body.missing).toEqual([
      { key: pathString(added.path), source: added.value },
    ]);
    expect(body.total).toBe(row!.total);
  });
});
