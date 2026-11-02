import crypto from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { config } from '../src/config';
import { sql } from '../src/db';
import { tokenHash } from '../src/lib/auth-session';
import { clearJwksCache, decodeJwt } from '../src/lib/oauth/jwt';
import { appleClientSecret } from '../src/lib/oauth/providers';
import { POLICY_VERSIONS } from '../src/shared/legal';
import { auth, closeApp, createUser, getApp } from './helpers';

/**
 * Social sign-in integration tests. Provider HTTP is stubbed with a global
 * `fetch` mock: Google/Apple id_tokens are signed by a key generated here and
 * served through a fake JWKS, Telegram is a pure HMAC check, LinkedIn uses a
 * plain userinfo payload. No network call leaves the process.
 */

const GOOGLE_CLIENT_ID = 'test-google-client';

const { privateKey: rsaPrivate, publicKey: rsaPublic } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const rsaJwk = {
  ...(rsaPublic.export({ format: 'jwk' }) as Record<string, unknown>),
  kid: 'test-kid',
  alg: 'RS256',
  use: 'sig',
};

const createdEmails = new Set<string>();
const createdUserIds = new Set<string>();

afterAll(async () => {
  for (const id of createdUserIds) {
    await sql`delete from auth.users where id = ${id}`;
  }
  for (const email of createdEmails) {
    await sql`delete from auth.users where lower(email) = ${email}`;
  }
  await closeApp();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  clearJwksCache();
});

function b64url(value: Buffer | string): string {
  return Buffer.from(value).toString('base64url');
}

function signRsa(payload: Record<string, unknown>): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', kid: 'test-kid', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const signature = crypto
    .sign('sha256', Buffer.from(`${header}.${body}`), rsaPrivate)
    .toString('base64url');
  return `${header}.${body}.${signature}`;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function stubFetch(handler: FetchHandler) {
  const mock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : String((input as Request).url);
    return handler(url, init);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

function uniqueEmail(provider: string): string {
  const email = `oauth-${provider}-${crypto.randomUUID()}@example.test`;
  createdEmails.add(email);
  return email;
}

/** Start a provider flow and return its state plus the parsed authorize URL. */
async function startFlow(
  provider: string,
  options: { redirect?: string; locale?: string; platform?: string } = {},
) {
  const app = await getApp();
  const query = new URLSearchParams({
    platform: options.platform ?? 'web',
    locale: options.locale ?? 'en',
    redirect: options.redirect ?? '/account/security',
    termsVersion: POLICY_VERSIONS.terms,
    privacyVersion: POLICY_VERSIONS.privacy,
    acceptedTerms: '1',
  });
  const response = await app.inject({
    method: 'GET',
    url: `/api/auth/oauth/${provider}/start?${query.toString()}`,
  });
  expect(response.statusCode).toBe(302);
  const location = new URL(response.headers.location as string);
  // Every provider now echoes a standard OAuth `state` (Telegram Login is OIDC).
  const state = location.searchParams.get('state')!;
  return { state, location };
}

/** Like `startFlow`, but without the explicit consent flag (a sign-in page). */
async function startFlowNoConsent(provider: string, redirect = '/') {
  const app = await getApp();
  const query = new URLSearchParams({
    platform: 'web',
    locale: 'en',
    redirect,
    termsVersion: POLICY_VERSIONS.terms,
    privacyVersion: POLICY_VERSIONS.privacy,
  });
  const response = await app.inject({
    method: 'GET',
    url: `/api/auth/oauth/${provider}/start?${query.toString()}`,
  });
  expect(response.statusCode).toBe(302);
  const location = new URL(response.headers.location as string);
  return { state: location.searchParams.get('state')! };
}

async function stateNonce(state: string): Promise<string | null> {
  const [row] = await sql<{ nonce: string | null }[]>`
    select nonce from oauth_login_states where state_hash = ${tokenHash(state)}`;
  return row?.nonce ?? null;
}

async function exchange(code: string) {
  const app = await getApp();
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/oauth/exchange',
    payload: { code },
  });
  return response;
}

function googleTokenHandler(claims: Record<string, unknown>) {
  return (url: string) => {
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
      return jsonResponse({ keys: [rsaJwk] });
    }
    if (url === 'https://oauth2.googleapis.com/token') {
      return jsonResponse({ id_token: signRsa(claims) });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
}

function telegramTokenHandler(claims: Record<string, unknown>) {
  return (url: string, init?: RequestInit) => {
    if (url === 'https://oauth.telegram.org/.well-known/jwks.json') {
      return jsonResponse({ keys: [rsaJwk] });
    }
    if (url === 'https://oauth.telegram.org/token') {
      const headers = new Headers(init?.headers as HeadersInit);
      expect(headers.get('authorization')).toBe(
        `Basic ${Buffer.from('123456789:test-telegram-secret').toString('base64')}`,
      );
      const body = new URLSearchParams(String(init?.body));
      expect(body.get('grant_type')).toBe('authorization_code');
      expect(body.get('redirect_uri')).toContain('/api/auth/oauth/telegram/callback');
      expect(body.get('code_verifier')).toBeTruthy();
      return jsonResponse({ access_token: 'telegram-token', id_token: signRsa(claims) });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
}

describe('social sign-in', () => {
  it('advertises the configured providers and rejects an unknown one', async () => {
    const app = await getApp();
    const list = await app.inject({ method: 'GET', url: '/api/auth/oauth/providers' });
    expect(list.statusCode).toBe(200);
    expect((list.json() as { providers: string[] }).providers.sort()).toEqual([
      'apple',
      'google',
      'linkedin',
      'telegram',
    ]);

    const unknown = await app.inject({ method: 'GET', url: '/api/auth/oauth/facebook/start' });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toEqual({ error: 'provider_not_available' });
  });

  it('requires the current policy versions to start', async () => {
    const app = await getApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/oauth/google/start?platform=web&locale=en&redirect=%2F',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'terms_required' });
  });

  it('refuses to create an account when the consent box was not ticked', async () => {
    const email = uniqueEmail('google');
    const app = await getApp();
    // Same start URL as a sign-in screen: policy versions, no explicit consent.
    const query = new URLSearchParams({
      platform: 'web',
      locale: 'en',
      redirect: '/',
      termsVersion: POLICY_VERSIONS.terms,
      privacyVersion: POLICY_VERSIONS.privacy,
    });
    const start = await app.inject({
      method: 'GET',
      url: `/api/auth/oauth/google/start?${query.toString()}`,
    });
    expect(start.statusCode).toBe(302);
    const state = new URL(start.headers.location as string).searchParams.get('state')!;
    const nonce = await stateNonce(state);
    stubFetch(
      googleTokenHandler({
        sub: `google-${crypto.randomUUID()}`,
        email,
        email_verified: true,
        nonce,
        iss: 'https://accounts.google.com',
        aud: GOOGLE_CLIENT_ID,
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
    );

    const callback = await app.inject({
      method: 'GET',
      url: `/api/auth/oauth/google/callback?state=${encodeURIComponent(state)}&code=test-code`,
    });
    expect(callback.statusCode).toBe(302);
    const target = new URL(callback.headers.location as string);
    expect(target.searchParams.get('error')).toBe('terms_required');
    expect(target.searchParams.get('code')).toBeNull();

    const [{ count }] = await sql<{ count: string }[]>`
      select count(*)::text as count from auth.users where lower(email) = ${email}`;
    expect(Number(count)).toBe(0);
  });

  it('lets an existing identity sign in without the consent flag', async () => {
    const email = uniqueEmail('google');
    const sub = `google-${crypto.randomUUID()}`;
    const app = await getApp();
    const exp = Math.floor(Date.now() / 1000) + 300;
    const claims = (nonce: string | null) => ({
      sub,
      email,
      email_verified: true,
      nonce,
      iss: 'https://accounts.google.com',
      aud: GOOGLE_CLIENT_ID,
      exp,
    });

    // First visit registers through sign-up (consent box ticked).
    const first = await startFlow('google');
    stubFetch(googleTokenHandler(claims(await stateNonce(first.state))));
    const firstCallback = await app.inject({
      method: 'GET',
      url: `/api/auth/oauth/google/callback?state=${encodeURIComponent(first.state)}&code=test-code`,
    });
    const firstCode = new URL(firstCallback.headers.location as string).searchParams.get('code')!;
    const firstBody = (await exchange(firstCode)).json() as { user: { id: string } };
    createdUserIds.add(firstBody.user.id);

    // Later sign-in from the normal sign-in screen has no consent box.
    const second = await startFlowNoConsent('google', '/');
    stubFetch(googleTokenHandler(claims(await stateNonce(second.state))));
    const secondCallback = await app.inject({
      method: 'GET',
      url: `/api/auth/oauth/google/callback?state=${encodeURIComponent(second.state)}&code=test-code`,
    });
    const secondCode = new URL(secondCallback.headers.location as string).searchParams.get('code')!;
    const secondBody = (await exchange(secondCode)).json() as { user: { id: string } };
    expect(secondBody.user.id).toBe(firstBody.user.id);
  });

  it('creates an account, records consent, and returns a working session', async () => {
    const email = uniqueEmail('google');
    const { state } = await startFlow('google');
    const nonce = await stateNonce(state);
    stubFetch(
      googleTokenHandler({
        sub: `google-${crypto.randomUUID()}`,
        email,
        email_verified: true,
        given_name: 'Ada',
        family_name: 'Lovelace',
        name: 'Ada Lovelace',
        nonce,
        iss: 'https://accounts.google.com',
        aud: GOOGLE_CLIENT_ID,
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
    );

    const app = await getApp();
    const callback = await app.inject({
      method: 'GET',
      url: `/api/auth/oauth/google/callback?state=${encodeURIComponent(state)}&code=test-code`,
    });
    expect(callback.statusCode).toBe(302);
    const target = new URL(callback.headers.location as string);
    expect(`${target.origin}${target.pathname}`).toBe(
      `${config.appWebUrl}/en/oauth-callback`,
    );
    const code = target.searchParams.get('code');
    expect(code).toBeTruthy();

    const exchanged = await exchange(code!);
    expect(exchanged.statusCode).toBe(200);
    const body = exchanged.json() as {
      token: string;
      user: { id: string; email: string };
      profile: { first_name: string | null; has_password: boolean };
      redirect: string;
    };
    expect(body.user.email).toBe(email);
    expect(body.profile.first_name).toBe('Ada');
    expect(body.profile.has_password).toBe(false);
    expect(body.redirect).toBe('/account/security');
    createdUserIds.add(body.user.id);

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(body.token) });
    expect(me.statusCode).toBe(200);
    expect((me.json() as { user: { id: string } }).user.id).toBe(body.user.id);

    const [user] = await sql<{ raw_app_meta_data: { provider: string }; email_confirmed_at: string | null }[]>`
      select raw_app_meta_data, email_confirmed_at::text as email_confirmed_at
      from auth.users where id = ${body.user.id}`;
    expect(user.raw_app_meta_data.provider).toBe('google');
    expect(user.email_confirmed_at).not.toBeNull();

    const consents = await sql<{ kind: string; context: string }[]>`
      select kind, context from account_consents where user_id = ${body.user.id}`;
    expect(consents.map((row) => row.kind).sort()).toEqual(['privacy', 'terms']);
    expect(consents.every((row) => row.context === 'signup')).toBe(true);

    const identities = await sql<{ provider: string; email_verified: boolean }[]>`
      select provider, email_verified from auth_oauth_identities where user_id = ${body.user.id}`;
    expect(identities).toEqual([{ provider: 'google', email_verified: true }]);
  });

  it('refuses a replayed state and keeps the exchange code single-use', async () => {
    const email = uniqueEmail('google');
    const { state } = await startFlow('google');
    const nonce = await stateNonce(state);
    const claims = {
      sub: `google-${crypto.randomUUID()}`,
      email,
      email_verified: true,
      nonce,
      iss: 'https://accounts.google.com',
      aud: GOOGLE_CLIENT_ID,
      exp: Math.floor(Date.now() / 1000) + 300,
    };
    stubFetch(googleTokenHandler(claims));
    const app = await getApp();

    const first = await app.inject({
      method: 'GET',
      url: `/api/auth/oauth/google/callback?state=${encodeURIComponent(state)}&code=test-code`,
    });
    const code = new URL(first.headers.location as string).searchParams.get('code')!;
    expect((await exchange(code)).statusCode).toBe(200);
    expect((await exchange(code)).statusCode).toBe(400);

    // Same state again: it was deleted, so the callback cannot be replayed.
    const replay = await app.inject({
      method: 'GET',
      url: `/api/auth/oauth/google/callback?state=${encodeURIComponent(state)}&code=test-code`,
    });
    expect(replay.statusCode).toBe(302);
    const replayTarget = new URL(replay.headers.location as string);
    expect(replayTarget.searchParams.get('error')).toBe('state_expired');
    expect(replayTarget.searchParams.get('code')).toBeNull();

    const [{ count }] = await sql<{ count: string }[]>`
      select count(*)::text as count from auth.users where lower(email) = ${email}`;
    expect(Number(count)).toBe(1);
  });

  it('links a verified provider email to an existing confirmed account', async () => {
    const email = `oauth-link-${crypto.randomUUID()}@example.test`;
    createdEmails.add(email);
    const fixture = await createUser(email);
    const { state } = await startFlow('google');
    const nonce = await stateNonce(state);
    stubFetch(
      googleTokenHandler({
        sub: `google-${crypto.randomUUID()}`,
        email,
        email_verified: true,
        nonce,
        iss: 'https://accounts.google.com',
        aud: GOOGLE_CLIENT_ID,
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
    );
    const app = await getApp();
    const callback = await app.inject({
      method: 'GET',
      url: `/api/auth/oauth/google/callback?state=${encodeURIComponent(state)}&code=test-code`,
    });
    const code = new URL(callback.headers.location as string).searchParams.get('code')!;
    const exchanged = await exchange(code);
    expect(exchanged.statusCode).toBe(200);
    expect((exchanged.json() as { user: { id: string } }).user.id).toBe(fixture.id);

    // A password account keeps its password; the provider only adds an identity.
    const [identity] = await sql<{ user_id: string }[]>`
      select user_id from auth_oauth_identities where user_id = ${fixture.id}`;
    expect(identity.user_id).toBe(fixture.id);
  });

  it('refuses to link an unverified provider email to an existing account', async () => {
    const email = `oauth-conflict-${crypto.randomUUID()}@example.test`;
    createdEmails.add(email);
    const fixture = await createUser(email);
    const { state } = await startFlow('google');
    const nonce = await stateNonce(state);
    stubFetch(
      googleTokenHandler({
        sub: `google-${crypto.randomUUID()}`,
        email,
        email_verified: false,
        nonce,
        iss: 'https://accounts.google.com',
        aud: GOOGLE_CLIENT_ID,
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
    );
    const app = await getApp();
    const callback = await app.inject({
      method: 'GET',
      url: `/api/auth/oauth/google/callback?state=${encodeURIComponent(state)}&code=test-code`,
    });
    expect(callback.statusCode).toBe(302);
    expect(new URL(callback.headers.location as string).searchParams.get('error')).toBe(
      'email_conflict',
    );

    const [{ count }] = await sql<{ count: string }[]>`
      select count(*)::text as count from auth_oauth_identities where user_id = ${fixture.id}`;
    expect(Number(count)).toBe(0);
  });

  it('signs in with Telegram OIDC (no email) and reuses the identity', async () => {
    const telegramId = String(700000000 + Math.floor(Math.random() * 100000));
    const app = await getApp();
    const claims = {
      iss: 'https://oauth.telegram.org',
      aud: '123456789',
      sub: telegramId,
      name: 'Tigran OAuth',
      given_name: 'Tigran',
      family_name: 'OAuth',
      preferred_username: 'tigran_oauth',
      picture: 'https://example.test/telegram.png',
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 300,
    };

    async function telegramCallback() {
      const { state, location } = await startFlow('telegram');
      // PKCE + OIDC params, no legacy bot-token hash flow.
      expect(location.origin).toBe('https://oauth.telegram.org');
      expect(location.searchParams.get('client_id')).toBe('123456789');
      expect(location.searchParams.get('scope')).toBe('openid profile');
      expect(location.searchParams.get('code_challenge')).toBeTruthy();
      expect(location.searchParams.get('code_challenge_method')).toBe('S256');
      stubFetch(telegramTokenHandler(claims));
      const response = await app.inject({
        method: 'GET',
        url: `/api/auth/oauth/telegram/callback?state=${encodeURIComponent(state)}&code=telegram-code`,
      });
      expect(response.statusCode).toBe(302);
      const url = new URL(response.headers.location as string);
      expect(url.searchParams.get('error')).toBeNull();
      return url.searchParams.get('code')!;
    }

    const first = await exchange(await telegramCallback());
    expect(first.statusCode).toBe(200);
    const firstBody = first.json() as { user: { id: string; email: string | null } };
    expect(firstBody.user.email).toBeNull();
    createdUserIds.add(firstBody.user.id);

    const second = await exchange(await telegramCallback());
    expect(second.statusCode).toBe(200);
    const secondBody = second.json() as { user: { id: string } };
    expect(secondBody.user.id).toBe(firstBody.user.id);

    const identities = await sql<{ provider: string }[]>`
      select provider from auth_oauth_identities where user_id = ${firstBody.user.id}`;
    expect(identities).toEqual([{ provider: 'telegram' }]);
  });

  it('rejects a Telegram id_token issued for another client', async () => {
    const app = await getApp();
    const { state } = await startFlow('telegram');
    stubFetch(
      telegramTokenHandler({
        iss: 'https://oauth.telegram.org',
        aud: '999999999',
        sub: '700000001',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
    );
    const response = await app.inject({
      method: 'GET',
      url: `/api/auth/oauth/telegram/callback?state=${encodeURIComponent(state)}&code=telegram-code`,
    });
    expect(response.statusCode).toBe(302);
    expect(new URL(response.headers.location as string).searchParams.get('error')).toBe(
      'provider_verification_failed',
    );
  });

  it('signs in with LinkedIn through userinfo', async () => {
    const email = uniqueEmail('linkedin');
    const { state } = await startFlow('linkedin');
    stubFetch((url) => {
      if (url === 'https://www.linkedin.com/oauth/v2/accessToken') {
        return jsonResponse({ access_token: 'linkedin-token' });
      }
      if (url === 'https://api.linkedin.com/v2/userinfo') {
        return jsonResponse({
          sub: `linkedin-${crypto.randomUUID()}`,
          name: 'Lina Doe',
          given_name: 'Lina',
          family_name: 'Doe',
          email,
          email_verified: true,
          locale: { country: 'ES', language: 'es' },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    const app = await getApp();
    const callback = await app.inject({
      method: 'GET',
      url: `/api/auth/oauth/linkedin/callback?state=${encodeURIComponent(state)}&code=test-code`,
    });
    const code = new URL(callback.headers.location as string).searchParams.get('code')!;
    const exchanged = await exchange(code);
    expect(exchanged.statusCode).toBe(200);
    const body = exchanged.json() as { user: { id: string; email: string } };
    expect(body.user.email).toBe(email);
    createdUserIds.add(body.user.id);
  });

  it('lets a passwordless account delete itself with the typed confirmation', async () => {
    const email = uniqueEmail('google');
    const { state } = await startFlow('google');
    const nonce = await stateNonce(state);
    stubFetch(
      googleTokenHandler({
        sub: `google-${crypto.randomUUID()}`,
        email,
        email_verified: true,
        nonce,
        iss: 'https://accounts.google.com',
        aud: GOOGLE_CLIENT_ID,
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
    );
    const app = await getApp();
    const callback = await app.inject({
      method: 'GET',
      url: `/api/auth/oauth/google/callback?state=${encodeURIComponent(state)}&code=test-code`,
    });
    const code = new URL(callback.headers.location as string).searchParams.get('code')!;
    const session = (await exchange(code)).json() as { token: string };

    const deletion = await app.inject({
      method: 'POST',
      url: '/api/account/delete',
      headers: auth(session.token),
      payload: { confirmation: email },
    });
    expect(deletion.statusCode).toBe(200);
    expect(deletion.json()).toEqual({ deleted: true });
  });

  it('rejects an id_token signed for another audience', async () => {
    const { verifyIdToken } = await import('../src/lib/oauth/jwt');
    const token = signRsa({
      sub: 'someone',
      iss: 'https://accounts.google.com',
      aud: 'another-client',
      exp: Math.floor(Date.now() / 1000) + 300,
    });
    stubFetch(() => jsonResponse({ keys: [rsaJwk] }));
    await expect(
      verifyIdToken(token, {
        jwksUrl: 'https://example.test/jwks',
        issuer: 'https://accounts.google.com',
        audience: GOOGLE_CLIENT_ID,
      }),
    ).rejects.toThrow('bad_audience');
  });

  it('mints a valid ES256 Apple client secret', () => {
    const secret = appleClientSecret();
    const parts = decodeJwt(secret);
    expect(parts.header.alg).toBe('ES256');
    expect(parts.header.kid).toBe('TESTKEY001');
    expect(parts.payload.iss).toBe('TESTTEAM01');
    expect(parts.payload.sub).toBe('app.attndio.test');
    expect(parts.payload.aud).toBe('https://appleid.apple.com');
  });

  it('keeps policy kinds in sync with account_consents', () => {
    // Guards the consent loop against a new policy kind the table rejects.
    expect(Object.keys(POLICY_VERSIONS).sort()).toEqual(['privacy', 'terms']);
  });
});
