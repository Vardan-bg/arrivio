import crypto from 'node:crypto';

import { config } from '../../config';
import { signEs256, verifyIdToken } from './jwt';

/**
 * Provider adapters for Google, Apple, Telegram and LinkedIn.
 *
 * The flow is server-side authorization-code: this API builds the authorize
 * URL, receives the callback, exchanges the code with its own client secret
 * and returns a normalized profile. No provider SDK runs in the app, so the
 * same flow works on web and in the native browser session, and no secret is
 * shipped.
 */

export type OAuthProvider = 'google' | 'apple' | 'telegram' | 'linkedin';

export const OAUTH_PROVIDERS: readonly OAuthProvider[] = [
  'google',
  'apple',
  'telegram',
  'linkedin',
];

export type OAuthProfile = {
  providerUserId: string;
  email: string | null;
  emailVerified: boolean;
  firstName: string | null;
  lastName: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  locale: string | null;
};

export class OAuthError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message ?? code);
    this.name = 'OAuthError';
    this.code = code;
  }
}

export function isOAuthProvider(value: string): value is OAuthProvider {
  return (OAUTH_PROVIDERS as readonly string[]).includes(value);
}

function nonEmpty(value: string): boolean {
  return value.trim().length > 0;
}

export function providerAvailable(provider: OAuthProvider): boolean {
  const oauth = config.oauth;
  switch (provider) {
    case 'google':
      return nonEmpty(oauth.google.clientId) && nonEmpty(oauth.google.clientSecret);
    case 'apple':
      return (
        nonEmpty(oauth.apple.clientId) &&
        nonEmpty(oauth.apple.teamId) &&
        nonEmpty(oauth.apple.keyId) &&
        nonEmpty(oauth.apple.privateKey)
      );
    case 'telegram':
      return nonEmpty(oauth.telegram.botId) && nonEmpty(oauth.telegram.botToken);
    case 'linkedin':
      return nonEmpty(oauth.linkedin.clientId) && nonEmpty(oauth.linkedin.clientSecret);
    default:
      return false;
  }
}

export function availableProviders(): OAuthProvider[] {
  return OAUTH_PROVIDERS.filter(providerAvailable);
}

/** The redirect URI registered in the provider dashboard (must match exactly). */
export function callbackUrl(provider: OAuthProvider, state: string): string {
  const base = `${config.oauth.callbackBaseUrl}/api/auth/oauth/${provider}/callback`;
  // Telegram preserves the configured `return_to` URL and appends its own
  // query parameters; it does not echo an OAuth `state` parameter. Carrying the
  // state as a path segment keeps CSRF protection without relying on that.
  return provider === 'telegram' ? `${base}/${encodeURIComponent(state)}` : base;
}

export type AuthorizationStart = {
  url: string;
  codeVerifier: string | null;
  nonce: string | null;
};

function base64Url(bytes: number): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

function pkceChallenge(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

export function buildAuthorization(
  provider: OAuthProvider,
  state: string,
  redirectUri: string,
): AuthorizationStart {
  if (!providerAvailable(provider)) throw new OAuthError('provider_not_available');
  const oauth = config.oauth;

  if (provider === 'google') {
    const nonce = base64Url(16);
    const codeVerifier = base64Url(32);
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', oauth.google.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('nonce', nonce);
    url.searchParams.set('prompt', 'select_account');
    url.searchParams.set('code_challenge', pkceChallenge(codeVerifier));
    url.searchParams.set('code_challenge_method', 'S256');
    return { url: url.toString(), codeVerifier, nonce };
  }

  if (provider === 'apple') {
    const nonce = base64Url(16);
    const url = new URL('https://appleid.apple.com/auth/authorize');
    url.searchParams.set('client_id', oauth.apple.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'name email');
    // Apple requires form_post; the callback route accepts POST for this.
    url.searchParams.set('response_mode', 'form_post');
    url.searchParams.set('state', state);
    url.searchParams.set('nonce', nonce);
    return { url: url.toString(), codeVerifier: null, nonce };
  }

  if (provider === 'telegram') {
    // Telegram has no PKCE/nonce; `hash` in the callback is the integrity check.
    // The page runs top-level (no `embed=1`, which is for the widget iframe) and
    // redirects to `return_to` once the person confirms.
    const origin = new URL(redirectUri).origin;
    const url = new URL('https://oauth.telegram.org/auth');
    url.searchParams.set('bot_id', oauth.telegram.botId);
    url.searchParams.set('origin', origin);
    url.searchParams.set('return_to', redirectUri);
    return { url: url.toString(), codeVerifier: null, nonce: null };
  }

  const url = new URL('https://www.linkedin.com/oauth/v2/authorization');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', oauth.linkedin.clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', 'openid profile email');
  url.searchParams.set('state', state);
  return { url: url.toString(), codeVerifier: null, nonce: null };
}

async function postForm(url: string, body: URLSearchParams): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new OAuthError('provider_unreachable');
  }
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!response.ok || !parsed || typeof parsed !== 'object') {
    throw new OAuthError('provider_error', `token endpoint returned ${response.status}`);
  }
  return parsed as Record<string, unknown>;
}

async function getJson(url: string, accessToken: string): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new OAuthError('provider_unreachable');
  }
  const parsed = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !parsed) {
    throw new OAuthError('provider_error', `userinfo returned ${response.status}`);
  }
  return parsed;
}

function asString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function asFlag(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === '1';
}

function asNameParts(name: unknown): { first: string | null; last: string | null } {
  const full = asString(name);
  if (!full) return { first: null, last: null };
  const [first, ...rest] = full.split(/\s+/);
  return { first: first || null, last: rest.length ? rest.join(' ') : null };
}

/**
 * Apple's `client_secret` is a short-lived ES256 JWT signed with the `.p8`
 * key. It is regenerated at most once an hour.
 */
const appleSecretCache = new Map<string, { secret: string; expiresAt: number }>();

export function appleClientSecret(nowSeconds = Math.floor(Date.now() / 1000)): string {
  const { clientId, teamId, keyId, privateKey } = config.oauth.apple;
  if (!clientId || !teamId || !keyId || !privateKey) throw new OAuthError('provider_not_available');
  const cacheKey = `${teamId}:${keyId}:${clientId}`;
  const cached = appleSecretCache.get(cacheKey);
  if (cached && cached.expiresAt - 60 > nowSeconds) return cached.secret;

  // `.env` files store the PEM as one line; accept both real newlines and the
  // escaped form.
  const pem = privateKey.includes('\\n') ? privateKey.replace(/\\n/g, '\n') : privateKey;
  const expiresAt = nowSeconds + 3600;
  const secret = signEs256(
    {
      iss: teamId,
      iat: nowSeconds,
      exp: expiresAt,
      aud: 'https://appleid.apple.com',
      sub: clientId,
    },
    pem,
    keyId,
  );
  appleSecretCache.set(cacheKey, { secret, expiresAt });
  return secret;
}

/** Exported for tests: validates Telegram's HMAC `hash` over the callback data. */
export function telegramHashFor(data: Record<string, string>, botToken: string): string {
  const checkString = Object.keys(data)
    .filter((key) => key !== 'hash')
    .sort()
    .map((key) => `${key}=${data[key]}`)
    .join('\n');
  const secretKey = crypto.createHash('sha256').update(botToken).digest();
  return crypto.createHmac('sha256', secretKey).update(checkString).digest('hex');
}

function telegramProfile(params: Record<string, string>): OAuthProfile {
  const { botToken, authMaxAgeSeconds } = config.oauth.telegram;
  const provided = params.hash ?? '';
  const expected = telegramHashFor(params, botToken);
  const providedBuffer = Buffer.from(provided, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  if (
    providedBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    throw new OAuthError('provider_verification_failed');
  }
  const authDate = Number(params.auth_date);
  if (!Number.isFinite(authDate) || authDate * 1000 + authMaxAgeSeconds * 1000 < Date.now()) {
    throw new OAuthError('provider_verification_failed');
  }
  const id = asString(params.id);
  if (!id || !/^\d+$/.test(id)) throw new OAuthError('provider_verification_failed');
  return {
    providerUserId: id,
    // Telegram never reveals an email address.
    email: null,
    emailVerified: false,
    firstName: asString(params.first_name),
    lastName: asString(params.last_name),
    displayName: asString(params.username) ?? asString(params.first_name),
    avatarUrl: asString(params.photo_url),
    locale: null,
  };
}

export type ProviderCallbackInput = {
  params: Record<string, string>;
  redirectUri: string;
  codeVerifier: string | null;
  nonce: string | null;
};

export async function fetchProviderProfile(
  provider: OAuthProvider,
  input: ProviderCallbackInput,
): Promise<OAuthProfile> {
  if (!providerAvailable(provider)) throw new OAuthError('provider_not_available');
  const oauth = config.oauth;
  const { params, redirectUri } = input;

  if (params.error) throw new OAuthError('access_denied');
  const code = params.code;
  if (!code && provider !== 'telegram') throw new OAuthError('provider_error');

  if (provider === 'telegram') return telegramProfile(params);

  if (provider === 'google') {
    const token = await postForm(
      'https://oauth2.googleapis.com/token',
      new URLSearchParams({
        code: code!,
        client_id: oauth.google.clientId,
        client_secret: oauth.google.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        ...(input.codeVerifier ? { code_verifier: input.codeVerifier } : {}),
      }),
    );
    const idToken = asString(token.id_token);
    if (!idToken) throw new OAuthError('provider_error');
    const claims = await verifyIdToken(idToken, {
      jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
      issuer: ['accounts.google.com', 'https://accounts.google.com'],
      audience: oauth.google.clientId,
      nonce: input.nonce,
    }).catch(() => {
      throw new OAuthError('provider_verification_failed');
    });
    const sub = asString(claims.sub);
    if (!sub) throw new OAuthError('provider_verification_failed');
    return {
      providerUserId: sub,
      email: asString(claims.email)?.toLowerCase() ?? null,
      emailVerified: asFlag(claims.email_verified),
      firstName: asString(claims.given_name),
      lastName: asString(claims.family_name),
      displayName: asString(claims.name),
      avatarUrl: asString(claims.picture),
      locale: asString(claims.locale),
    };
  }

  if (provider === 'apple') {
    const token = await postForm(
      'https://appleid.apple.com/auth/token',
      new URLSearchParams({
        client_id: oauth.apple.clientId,
        client_secret: appleClientSecret(),
        code: code!,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
      }),
    );
    const idToken = asString(token.id_token);
    if (!idToken) throw new OAuthError('provider_error');
    const claims = await verifyIdToken(idToken, {
      jwksUrl: 'https://appleid.apple.com/auth/keys',
      issuer: 'https://appleid.apple.com',
      audience: oauth.apple.clientId,
      nonce: input.nonce,
    }).catch(() => {
      throw new OAuthError('provider_verification_failed');
    });
    const sub = asString(claims.sub);
    if (!sub) throw new OAuthError('provider_verification_failed');
    // Apple sends the person's name only on the first authorization, in a JSON
    // body field; later sign-ins carry no name at all.
    let first: string | null = null;
    let last: string | null = null;
    if (params.user) {
      try {
        const user = JSON.parse(params.user) as { name?: { firstName?: string; lastName?: string } };
        first = asString(user.name?.firstName);
        last = asString(user.name?.lastName);
      } catch {
        // Ignore a malformed name payload; the id_token is authoritative.
      }
    }
    return {
      providerUserId: sub,
      email:
        asString(claims.email)?.toLowerCase() ??
        asString(token.email)?.toLowerCase() ??
        null,
      // Apple marks relay addresses verified too; `is_private_email` still means
      // it routes to us, so treat it like any verified address.
      emailVerified: asFlag(claims.email_verified),
      firstName: first,
      lastName: last,
      displayName: [first, last].filter(Boolean).join(' ') || null,
      avatarUrl: null,
      locale: null,
    };
  }

  // LinkedIn: OIDC userinfo with the access token.
  const token = await postForm(
    'https://www.linkedin.com/oauth/v2/accessToken',
    new URLSearchParams({
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: redirectUri,
      client_id: oauth.linkedin.clientId,
      client_secret: oauth.linkedin.clientSecret,
    }),
  );
  const accessToken = asString(token.access_token);
  if (!accessToken) throw new OAuthError('provider_error');
  const me = await getJson('https://api.linkedin.com/v2/userinfo', accessToken);
  const sub = asString(me.sub);
  if (!sub) throw new OAuthError('provider_verification_failed');
  const nameParts = asNameParts(me.name);
  return {
    providerUserId: sub,
    email: asString(me.email)?.toLowerCase() ?? null,
    emailVerified: asFlag(me.email_verified),
    firstName: asString(me.given_name) ?? nameParts.first,
    lastName: asString(me.family_name) ?? nameParts.last,
    displayName: asString(me.name),
    avatarUrl: asString(me.picture),
    locale: asString(me.locale),
  };
}
