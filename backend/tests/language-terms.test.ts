import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import { auth, closeApp, createUser, fixtureToken, getApp } from './helpers';

const stamp = Date.now();
const adminEmail = `terms-admin-${stamp}@attndio.test`;
const userEmail = `terms-user-${stamp}@attndio.test`;
const CODE = 'hy';
const SOURCE = `push-${stamp}`;

let app: Awaited<ReturnType<typeof getApp>>;
let adminToken = '';
let userToken = '';
const userIds: string[] = [];

beforeAll(async () => {
  app = await getApp();
  const admin = await createUser(adminEmail);
  userIds.push(admin.id);
  await sql`update profiles set is_admin = true where id = ${admin.id}`;
  adminToken = fixtureToken(adminEmail);

  const user = await createUser(userEmail);
  userIds.push(user.id);
  userToken = fixtureToken(userEmail);
});

afterAll(async () => {
  await sql`delete from language_terms where source like ${`%-${stamp}`}`;
  if (userIds.length) await sql`delete from auth.users where id in ${sql(userIds)}`;
  await closeApp();
});

describe('admin language terms', () => {
  it('rejects anonymous and non-admin callers', async () => {
    const anon = await app.inject({ method: 'GET', url: '/api/admin/language-terms' });
    expect(anon.statusCode).toBe(401);

    const forbidden = await app.inject({
      method: 'GET',
      url: '/api/admin/language-terms',
      headers: auth(userToken),
    });
    expect(forbidden.statusCode).toBe(403);

    const forbiddenWrite = await app.inject({
      method: 'PUT',
      url: `/api/admin/language-terms/${CODE}`,
      headers: auth(userToken),
      payload: { source: SOURCE, translation: 'պուշ' },
    });
    expect(forbiddenWrite.statusCode).toBe(403);
  });

  it('creates, lists, updates and deletes a term', async () => {
    const create = await app.inject({
      method: 'PUT',
      url: `/api/admin/language-terms/${CODE}`,
      headers: auth(adminToken),
      payload: { source: SOURCE, translation: 'պուշ' },
    });
    expect(create.statusCode, create.body).toBe(200);

    const list = await app.inject({
      method: 'GET',
      url: `/api/admin/language-terms?code=${CODE}`,
      headers: auth(adminToken),
    });
    expect(list.statusCode).toBe(200);
    const { terms } = list.json() as {
      terms: { code: string; source: string; translation: string; updatedAt: string }[];
    };
    const created = terms.find((term) => term.source === SOURCE);
    expect(created).toMatchObject({ code: CODE, translation: 'պուշ' });
    expect(terms.every((term) => term.code === CODE)).toBe(true);

    const update = await app.inject({
      method: 'PUT',
      url: `/api/admin/language-terms/${CODE}`,
      headers: auth(adminToken),
      payload: { source: SOURCE, translation: 'գործարկում' },
    });
    expect(update.statusCode).toBe(200);
    const [row] = await sql<{ translation: string; updated_at: Date }[]>`
      select translation, updated_at from language_terms
      where code = ${CODE} and source = ${SOURCE}`;
    expect(row.translation).toBe('գործարկում');

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/admin/language-terms/${CODE}`,
      headers: auth(adminToken),
      payload: { source: SOURCE },
    });
    expect(removed.statusCode).toBe(200);
    const gone = await sql`select 1 from language_terms where code = ${CODE} and source = ${SOURCE}`;
    expect(gone).toHaveLength(0);

    const missing = await app.inject({
      method: 'DELETE',
      url: `/api/admin/language-terms/${CODE}`,
      headers: auth(adminToken),
      payload: { source: SOURCE },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('validates input and rejects unknown languages', async () => {
    for (const payload of [
      { source: '', translation: 'x' },
      { source: 'x', translation: '' },
      { source: 'x'.repeat(201), translation: 'x' },
      { source: 'x', translation: 'x'.repeat(201) },
    ]) {
      const res = await app.inject({
        method: 'PUT',
        url: `/api/admin/language-terms/${CODE}`,
        headers: auth(adminToken),
        payload,
      });
      expect(res.statusCode).toBe(400);
    }

    const unknown = await app.inject({
      method: 'PUT',
      url: '/api/admin/language-terms/nope',
      headers: auth(adminToken),
      payload: { source: 'push', translation: 'x' },
    });
    expect(unknown.statusCode).toBe(404);

    const noSource = await app.inject({
      method: 'DELETE',
      url: `/api/admin/language-terms/${CODE}`,
      headers: auth(adminToken),
      payload: { source: ' ' },
    });
    expect(noSource.statusCode).toBe(400);
  });
});
