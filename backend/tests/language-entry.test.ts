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
import { flattenLocale, pathString, readEnglishLocale } from '../src/lib/translate';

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
});
