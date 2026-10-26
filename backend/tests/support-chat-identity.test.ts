import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { config } from '../src/config';
import { sql } from '../src/db';
import { supportChatIdentity } from '../src/lib/support-chat-identity';
import { auth, closeApp, createUser, getApp } from './helpers';

let users: Awaited<ReturnType<typeof createUser>>[] = [];
beforeAll(async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(config.databaseUrl).hostname))
    throw Error('local_database_required');
  users = [
    await createUser(`support-identity-a-${randomUUID()}@test.invalid`),
    await createUser(`support-identity-b-${randomUUID()}@test.invalid`),
  ];
});
afterAll(async () => {
  for (const user of users) await sql`delete from auth.users where id=${user.id}`;
  await closeApp();
  await sql.end();
});

it('returns the same private random token across devices, concurrent opens and backend restarts', async () => {
  const identities = await Promise.all(
    Array.from({ length: 4 }, () => supportChatIdentity(users[0].id, config.crispBot.websiteId)),
  );
  const tokens = identities.map((identity) => identity.token);
  expect(identities[0].email).toBe(users[0].email);
  expect(new Set(tokens).size).toBe(1);
  expect(tokens[0]).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  expect(tokens[0]).not.toBe(users[0].id);
  expect(tokens[0]).not.toContain(users[0].email);
  await closeApp();
  expect((await supportChatIdentity(users[0].id, config.crispBot.websiteId)).token).toBe(tokens[0]);
  expect((await supportChatIdentity(users[1].id, config.crispBot.websiteId)).token).not.toBe(
    tokens[0],
  );
  expect((await supportChatIdentity(users[0].id, 'different-workspace')).token).not.toBe(tokens[0]);
});

it('requires authentication and never lets a client request another account’s history token', async () => {
  const app = await getApp();
  const request = { method: 'POST' as const, url: '/api/support/crisp/identity' };
  expect((await app.inject(request)).statusCode).toBe(401);
  expect((await app.inject({ ...request, headers: auth('invalid') })).statusCode).toBe(401);
  const a = await app.inject({ ...request, headers: auth(users[0].token) });
  const b = await app.inject({
    ...request,
    headers: auth(users[1].token),
    payload: { userId: users[0].id, email: 'somebody-else@test.invalid' },
  });
  expect(a.statusCode).toBe(200);
  expect(a.headers['cache-control']).toBe('no-store');
  expect(a.json()).toEqual(await supportChatIdentity(users[0].id, config.crispBot.websiteId));
  expect(b.statusCode).toBe(200);
  expect(b.json()).toEqual(await supportChatIdentity(users[1].id, config.crispBot.websiteId));
  expect(a.json().token).not.toBe(b.json().token);
});

it('keeps bearer tokens inaccessible through direct client database roles', async () => {
  const [table] = await sql`select relrowsecurity from pg_class
    where oid='public.support_chat_identities'::regclass`;
  expect(table.relrowsecurity).toBe(true);
  for (const role of ['anon', 'authenticated']) {
    const [privilege] = await sql`select has_table_privilege(${role},
      'public.support_chat_identities', 'SELECT,INSERT,UPDATE,DELETE') as allowed`;
    expect(privilege.allowed).toBe(false);
  }
});
