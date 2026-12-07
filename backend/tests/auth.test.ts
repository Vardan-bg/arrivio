import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';

import { auth, cleanupFixture, closeApp, registerUser, getApp, login } from './helpers';
import { sql } from '../src/db';
import { POLICY_VERSIONS } from '../src/shared/legal';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('auth', () => {
  let email = '';
  let password = 'testpass123';
  let token = '';
  let userId = '';

  beforeAll(async () => {
    await getApp();
    email = `auth-${Date.now()}@attndio.test`;
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });
  afterEach(() => vi.restoreAllMocks());

  it('signup requires email and password', async () => {
    const app = await getApp();
    const noBody = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: {} });
    expect(noBody.statusCode).toBe(400);

    const short = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { email: 'x@y.test', password: '123' } });
    expect(short.statusCode).toBe(400);

    const malformed = await app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email: 'abc', password: 'testpass123' },
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().error).toBe('invalid_email');
  });

  it('signup creates a user and returns a token', async () => {
    const hash = vi.spyOn(bcrypt, 'hash');
    const user = await registerUser(email, { isOwner: true });
    expect(hash).toHaveBeenCalledWith(password, 4);
    expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
    userId = user.id;
    ids.userIds.push(userId);
    expect(user.token.split('.')).toHaveLength(3);
    const me = await (await getApp()).inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: auth(user.token),
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.id).toBe(userId);
    const [stored] = await sql<{ encrypted_password: string }[]>`
      select encrypted_password from auth.users where id = ${userId}`;
    expect(bcrypt.getRounds(stored.encrypted_password)).toBe(4);
    expect(await bcrypt.compare(password, stored.encrypted_password)).toBe(true);
  });

  it('signup stores the supplied name and an object metadata payload', async () => {
    const app = await getApp();
    const namedEmail = `auth-named-${Date.now()}@attndio.test`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: {
        email: namedEmail,
        password,
        firstName: 'Ada',
        lastName: 'Lovelace',
        acceptedTerms: true,
        termsVersion: POLICY_VERSIONS.terms,
        privacyVersion: POLICY_VERSIONS.privacy,
      },
    });
    expect([200, 201]).toContain(res.statusCode);
    const id = (res.json() as { user: { id: string } }).user.id;
    ids.userIds.push(id);

    const [profile] = await sql<{ first_name: string | null; last_name: string | null }[]>`
      select first_name, last_name from profiles where id = ${id}`;
    expect(profile).toMatchObject({ first_name: 'Ada', last_name: 'Lovelace' });

    // Regression: passing JSON.stringify(...) straight to the jsonb column
    // double-encodes it, so handle_new_user() read null names from a string.
    const [meta] = await sql<{ kind: string; first: string | null }[]>`
      select jsonb_typeof(raw_user_meta_data) as kind,
             raw_user_meta_data ->> 'first_name' as first
      from auth.users where id = ${id}`;
    expect(meta.kind).toBe('object');
    expect(meta.first).toBe('Ada');
  });

  it('signup rejects duplicate email with 409', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: {
        email,
        password,
        acceptedTerms: true,
        termsVersion: POLICY_VERSIONS.terms,
        privacyVersion: POLICY_VERSIONS.privacy,
      },
    });
    expect(res.statusCode).toBe(409);
  });

  it('login rejects wrong password and unknown email', async () => {
    const app = await getApp();
    const wrongPass = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password: 'wrongpass' },
    });
    expect(wrongPass.statusCode).toBe(401);

    const unknown = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: `nope-${Date.now()}@attndio.test`, password },
    });
    expect(unknown.statusCode).toBe(401);
  });

  it('login returns a token and user', async () => {
    token = await login(email);
    expect(token.split('.')).toHaveLength(3);
  });

  it('me requires auth and returns the profile', async () => {
    const app = await getApp();
    const unauth = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(unauth.statusCode).toBe(401);

    const ok = await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(token) });
    expect(ok.statusCode).toBe(200);
    const body = ok.json() as { user: { id: string }; profile: { is_queue_owner: boolean } };
    expect(body.user.id).toBe(userId);
    expect(body.profile.is_queue_owner).toBe(true);
  });

  it('email-exists detects existing and missing emails', async () => {
    const app = await getApp();
    const exists = await app.inject({
      method: 'POST',
      url: '/api/auth/email-exists',
      payload: { email },
    });
    expect(exists.statusCode).toBe(200);
    expect((exists.json() as { exists: boolean }).exists).toBe(true);

    const missing = await app.inject({
      method: 'POST',
      url: '/api/auth/email-exists',
      payload: { email: `nope-${Date.now()}@attndio.test` },
    });
    expect((missing.json() as { exists: boolean }).exists).toBe(false);
  });

  it('signup stores the UI locale on the account', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: {
        email: `auth-locale-${Date.now()}@attndio.test`,
        password,
        locale: 'ru',
        acceptedTerms: true,
        termsVersion: POLICY_VERSIONS.terms,
        privacyVersion: POLICY_VERSIONS.privacy,
      },
    });
    expect([200, 201]).toContain(res.statusCode);
    const body = res.json() as { user: { id: string }; token: string; profile: { locale: string } };
    ids.userIds.push(body.user.id);
    expect(body.profile.locale).toBe('ru');

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(body.token) });
    expect((me.json() as { profile: { locale: string } }).profile.locale).toBe('ru');
  });

  it('lets the account change its UI locale and rejects unknown codes', async () => {
    const app = await getApp();
    const user = await registerUser(`auth-locale-patch-${Date.now()}@attndio.test`);
    ids.userIds.push(user.id);

    const anon = await app.inject({
      method: 'PATCH',
      url: '/api/account/locale',
      payload: { locale: 'es' },
    });
    expect(anon.statusCode).toBe(401);

    const unknown = await app.inject({
      method: 'PATCH',
      url: '/api/account/locale',
      headers: auth(user.token),
      payload: { locale: 'xx' },
    });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().error).toBe('unknown_locale');

    const ok = await app.inject({
      method: 'PATCH',
      url: '/api/account/locale',
      headers: auth(user.token),
      payload: { locale: 'ru' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().locale).toBe('ru');

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(user.token) });
    expect((me.json() as { profile: { locale: string } }).profile.locale).toBe('ru');
  });
});
