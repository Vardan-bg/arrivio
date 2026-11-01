import crypto from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import { auth, cleanupFixture, closeApp, createUser, getApp } from './helpers';

const userIds: string[] = [];
const orgIds: string[] = [];

afterAll(async () => {
  await cleanupFixture({ orgIds, queueIds: [], userIds });
  await closeApp();
});

describe('business role on an existing account', () => {
  it('adds the owner role and creates the draft organization without a new account', async () => {
    const app = await getApp();
    const email = `roles-${crypto.randomUUID()}@example.test`;
    const user = await createUser(email);
    userIds.push(user.id);

    const [before] = await sql<{ is_queue_owner: boolean }[]>`
      select is_queue_owner from profiles where id = ${user.id}`;
    expect(before.is_queue_owner).toBe(false);

    const response = await app.inject({
      method: 'POST',
      url: '/api/account/become-owner',
      headers: auth(user.token),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      profile: { is_queue_owner: boolean; is_admin: boolean; is_reviewer: boolean };
    };
    expect(body.profile.is_queue_owner).toBe(true);
    // Self-service can never grant platform privileges.
    expect(body.profile.is_admin).toBe(false);
    expect(body.profile.is_reviewer).toBe(false);

    const orgs = await sql<{ id: string; status: string }[]>`
      select id, status from organizations where owner_id = ${user.id}`;
    expect(orgs).toHaveLength(1);
    expect(orgs[0].status).toBe('draft');
    orgIds.push(orgs[0].id);

    // Idempotent: the same account, one organization.
    const again = await app.inject({
      method: 'POST',
      url: '/api/account/become-owner',
      headers: auth(user.token),
    });
    expect(again.statusCode).toBe(200);
    const orgsAgain = await sql<{ id: string }[]>`
      select id from organizations where owner_id = ${user.id}`;
    expect(orgsAgain).toHaveLength(1);

    const [account] = await sql<{ id: string }[]>`
      select id from auth.users where lower(email) = ${email}`;
    expect(account.id).toBe(user.id);
  });

  it('requires a session', async () => {
    const app = await getApp();
    const response = await app.inject({ method: 'POST', url: '/api/account/become-owner' });
    expect(response.statusCode).toBe(401);
  });
});
