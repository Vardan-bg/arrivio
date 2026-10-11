import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import { readEnglishLocale, translateLocale } from '../src/lib/translate';
import { auth, closeApp, createUser, getApp, login } from './helpers';

const stamp = Date.now();
const adminEmail = `tr-admin-${stamp}@arrivio.test`;
const userEmail = `tr-user-${stamp}@arrivio.test`;

let app: Awaited<ReturnType<typeof getApp>>;
let adminToken = '';
let userToken = '';
const userIds: string[] = [];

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
  if (userIds.length) await sql`delete from auth.users where id in ${sql(userIds)}`;
  await closeApp();
});

describe('ui locale translation (K1)', () => {
  it('reads the English locale file', () => {
    const source = readEnglishLocale();
    expect(source.common).toBeTruthy();
    expect(typeof source).toBe('object');
  });

  it('noop provider echoes the source structure', async () => {
    const source = readEnglishLocale();
    const out = await translateLocale(source, 'hy', 'Armenian');
    expect(out).toEqual(source);
  });

  it('rejects non-admins', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(userToken),
      payload: { locales: ['hy'] },
    });
    expect(res.statusCode).toBe(403);
  });

  it('returns a locale file per requested language', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: ['hy', 'fr'] },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { files: Record<string, Record<string, unknown>> };
    expect(Object.keys(body.files).sort()).toEqual(['fr', 'hy']);
    const en = readEnglishLocale();
    expect(body.files.hy.common).toEqual(en.common);
  });

  it('rejects an empty locale list', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/translate-locales',
      headers: auth(adminToken),
      payload: { locales: [] },
    });
    expect(res.statusCode).toBe(400);
  });
});
