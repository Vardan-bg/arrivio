import bcrypt from 'bcryptjs';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { sql } from '../src/db';
import { TEST_PASSWORD, TEST_PASSWORD_HASH } from './fixtures/credentials';
import { auth, cleanupFixture, closeApp, createUser, fixtureToken, getApp } from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await cleanupFixture(ids);
  await closeApp();
});

describe('integration user fixtures', () => {
  it('uses a valid minimum-cost pregenerated password hash', async () => {
    expect(bcrypt.getRounds(TEST_PASSWORD_HASH)).toBe(4);
    expect(await bcrypt.compare(TEST_PASSWORD, TEST_PASSWORD_HASH)).toBe(true);
    expect(await bcrypt.compare('wrong password', TEST_PASSWORD_HASH)).toBe(false);
  });

  it('creates fresh users and valid tokens without signup, login, or bcrypt work', async () => {
    const app = await getApp();
    await app.ready();
    const hash = vi.spyOn(bcrypt, 'hash');
    const compare = vi.spyOn(bcrypt, 'compare');
    const inject = vi.spyOn(app, 'inject');
    const email = `fixture-${Date.now()}@arrivio.test`;
    const owner = await createUser(`  ${email.toUpperCase()}  `, {
      isOwner: true,
      isOperator: true,
    });
    ids.userIds.push(owner.id);
    const customer = await createUser(`fixture-customer-${Date.now()}@arrivio.test`);
    ids.userIds.push(customer.id);

    expect(hash).not.toHaveBeenCalled();
    expect(compare).not.toHaveBeenCalled();
    expect(inject).not.toHaveBeenCalled();
    expect(owner.id).not.toBe(customer.id);
    expect(owner.email).toBe(email);
    expect(fixtureToken(email)).toBe(owner.token);
    const claims = app.jwt.decode<{
      sub: string;
      aud: string;
      role: string;
      iat: number;
      exp: number;
    }>(owner.token, { complete: false });
    expect(claims).toMatchObject({ sub: owner.id, aud: 'authenticated', role: 'authenticated' });
    expect(claims!.exp - claims!.iat).toBe(7 * 24 * 3600);
    const stored = await sql<{ encrypted_password: string }[]>`
      select encrypted_password from auth.users where id in ${sql(ids.userIds)}`;
    expect(stored).toHaveLength(2);
    expect(stored.every((row) => row.encrypted_password === TEST_PASSWORD_HASH)).toBe(true);

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(owner.token) });
    expect(me.statusCode).toBe(200);
    expect(me.json().profile).toMatchObject({ is_queue_owner: true, is_operator: true });
    const org = await app.inject({ method: 'GET', url: '/api/orgs', headers: auth(owner.token) });
    expect(org.statusCode).toBe(200);
    expect(org.json().org).toBeTruthy();
    const plain = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: auth(customer.token),
    });
    expect(plain.json().profile).toMatchObject({ is_queue_owner: false, is_operator: false });
  });

  it('rejects an unknown fixture instead of silently creating or logging in a user', () => {
    expect(() => fixtureToken('missing@arrivio.test')).toThrow('No fixture created');
  });
});
