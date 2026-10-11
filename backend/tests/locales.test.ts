import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { config } from '../src/config';
import { sql } from '../src/db';
import { publishAll } from '../src/lib/locales';
import { auth, closeApp, createUser, getApp, login } from './helpers';

const stamp = Date.now();
const adminEmail = `loc-admin-${stamp}@arrivio.test`;
const userEmail = `loc-user-${stamp}@arrivio.test`;
const CODE = 'hy';

let app: Awaited<ReturnType<typeof getApp>>;
let adminToken = '';
let userToken = '';
let version = '';
const userIds: string[] = [];

async function publicLocales(): Promise<Response> {
  return fetch(`${config.supabaseUrl}/storage/v1/object/public/locales/manifest.json`);
}

beforeAll(async () => {
  app = await getApp();
  const admin = await createUser(adminEmail);
  userIds.push(admin.id);
  await sql`update profiles set is_admin = true where id = ${admin.id}`;
  adminToken = await login(adminEmail);

  const user = await createUser(userEmail);
  userIds.push(user.id);
  userToken = await login(userEmail);
});

afterAll(async () => {
  await sql`delete from language_resources where code = ${CODE}`;
  // Rebuild the published manifest so the test language does not linger in
  // Storage (the export set reads it).
  await publishAll().catch(() => {});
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

  it('publishes all stored languages', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/language-resources/publish-all',
      headers: auth(adminToken),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as { codes: string[] }).codes).toContain(CODE);
  });
});
