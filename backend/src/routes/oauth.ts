import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { config } from '../config';
import { getProfile, signToken } from '../lib/auth-session';
import {
  consumeLoginCode,
  consumeLoginState,
  createLoginState,
  issueLoginCode,
  resolveOAuthAccount,
  type LoginPlatform,
} from '../lib/oauth/accounts';
import {
  OAuthError,
  availableProviders,
  buildAuthorization,
  callbackUrl,
  fetchProviderProfile,
  isOAuthProvider,
  providerAvailable,
  type OAuthProvider,
} from '../lib/oauth/providers';
import { consumeRateLimit, sendRateLimited } from '../lib/rate-limit';

/**
 * Social sign-in routes. The browser (web tab or native auth session) is the
 * only redirect target, so no token ever appears in a URL: the provider
 * callback redirects with a one-time code that the app exchanges for the
 * session token over the normal API.
 */

const LOCALE_RE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/;

/** Only same-origin absolute paths; anything else lands on the home page. */
function safeRedirectPath(value: unknown): string {
  if (typeof value !== 'string') return '/';
  const trimmed = value.slice(0, 300);
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';
  return trimmed;
}

function safeLocale(value: unknown, fallback = 'en'): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  return LOCALE_RE.test(raw) ? raw : fallback;
}

function toPlatform(value: unknown): LoginPlatform {
  return value === 'native' ? 'native' : 'web';
}

function queryString(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function appRedirect(input: {
  platform: LoginPlatform;
  locale: string;
  code?: string;
  error?: string;
}): string {
  const params = new URLSearchParams();
  if (input.code) params.set('code', input.code);
  if (input.error) params.set('error', input.error);
  const query = params.toString();
  if (input.platform === 'native') {
    return `${config.appDeepLinkScheme}://oauth-callback${query ? `?${query}` : ''}`;
  }
  return `${config.appWebUrl}/${input.locale}/oauth-callback${query ? `?${query}` : ''}`;
}

function formParams(body: unknown): Record<string, string> {
  if (typeof body === 'string') {
    return Object.fromEntries(new URLSearchParams(body));
  }
  if (body && typeof body === 'object') {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
      if (typeof value === 'string') out[key] = value;
    }
    return out;
  }
  return {};
}

/** Errors that are safe (and useful) to show the person after the round trip. */
const PUBLIC_ERRORS = new Set([
  'access_denied',
  'provider_error',
  'provider_unreachable',
  'provider_verification_failed',
  'email_conflict',
  'terms_version_mismatch',
  'invalid_state',
]);

export const oauthRoutes = async (app: FastifyInstance) => {
  // Apple posts the authorization response as a form (`response_mode=form_post`);
  // Fastify has no urlencoded parser by default. Scoped to this plugin.
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (_request, body, done) => {
      done(null, body);
    },
  );

  app.get('/api/auth/oauth/providers', async () => ({ providers: availableProviders() }));

  app.get<{
    Params: { provider: string };
    Querystring: {
      platform?: string;
      locale?: string;
      redirect?: string;
      termsVersion?: string;
      privacyVersion?: string;
    };
  }>('/api/auth/oauth/:provider/start', async (request, reply) => {
    const { provider } = request.params;
    if (!isOAuthProvider(provider) || !providerAvailable(provider)) {
      return reply.code(404).send({ error: 'provider_not_available' });
    }
    const ipLimit = consumeRateLimit(`oauth-start:ip:${request.ip}`, 60, 15 * 60_000);
    if (!ipLimit.ok) return sendRateLimited(reply, ipLimit.retryAfter);

    const termsVersion = queryString(request.query.termsVersion);
    const privacyVersion = queryString(request.query.privacyVersion);
    if (!termsVersion || !privacyVersion) {
      return reply.code(400).send({ error: 'terms_required' });
    }

    // The raw state exists only in this URL and the provider round trip; only
    // its hash is stored, so a database read cannot replay a sign-in.
    const state = crypto.randomBytes(32).toString('base64url');
    const redirectUri = callbackUrl(provider, state);
    const start = buildAuthorization(provider, state, redirectUri);
    await createLoginState(
      provider,
      state,
      {
        redirectPath: safeRedirectPath(request.query.redirect),
        platform: toPlatform(request.query.platform),
        locale: safeLocale(request.query.locale),
        termsVersion,
        privacyVersion,
      },
      { codeVerifier: start.codeVerifier, nonce: start.nonce },
    );
    return reply.redirect(start.url);
  });

  async function handleCallback(
    request: FastifyRequest,
    reply: FastifyReply,
    provider: OAuthProvider,
    rawState: string,
    params: Record<string, string>,
  ) {
    const ipLimit = consumeRateLimit(`oauth-callback:ip:${request.ip}`, 120, 15 * 60_000);
    if (!ipLimit.ok) return sendRateLimited(reply, ipLimit.retryAfter);

    const state = await consumeLoginState(rawState);
    if (!state || state.provider !== provider) {
      // Without a trusted state we have no destination: use the web default.
      return reply.redirect(
        appRedirect({ platform: 'web', locale: 'en', error: 'state_expired' }),
      );
    }

    try {
      const profile = await fetchProviderProfile(provider, {
        params,
        redirectUri: callbackUrl(provider, rawState),
        codeVerifier: state.codeVerifier,
        nonce: state.nonce,
      });
      const account = await resolveOAuthAccount(provider, profile, {
        termsVersion: state.termsVersion,
        privacyVersion: state.privacyVersion,
        locale: state.locale,
      });
      const code = await issueLoginCode(account.userId, {
        redirectPath: state.redirectPath,
        platform: state.platform,
        locale: state.locale,
      });
      request.log.info(
        { event: 'auth.oauth_sign_in', provider, created: account.created },
        'social sign-in completed',
      );
      return reply.redirect(
        appRedirect({ platform: state.platform, locale: state.locale, code }),
      );
    } catch (error) {
      const code =
        error instanceof OAuthError && PUBLIC_ERRORS.has(error.code)
          ? error.code
          : 'provider_error';
      request.log.warn({ event: 'auth.oauth_failed', provider, reason: code }, 'social sign-in failed');
      return reply.redirect(
        appRedirect({ platform: state.platform, locale: state.locale, error: code }),
      );
    }
  }

  // Telegram appends its own query parameters to the configured `return_to`
  // and does not echo `state`; the state travels as a path segment instead.
  app.get<{ Params: { state: string } }>(
    '/api/auth/oauth/telegram/callback/:state',
    async (request, reply) => {
      const params: Record<string, string> = {};
      for (const [key, value] of Object.entries(request.query as Record<string, unknown>)) {
        if (typeof value === 'string') params[key] = value;
      }
      return handleCallback(request, reply, 'telegram', request.params.state, params);
    },
  );

  app.get<{ Params: { provider: string } }>(
    '/api/auth/oauth/:provider/callback',
    async (request, reply) => {
      if (!isOAuthProvider(request.params.provider)) {
        return reply.code(404).send({ error: 'provider_not_available' });
      }
      const params: Record<string, string> = {};
      for (const [key, value] of Object.entries(request.query as Record<string, unknown>)) {
        if (typeof value === 'string') params[key] = value;
      }
      return handleCallback(request, reply, request.params.provider, params.state ?? '', params);
    },
  );

  app.post<{ Params: { provider: string } }>(
    '/api/auth/oauth/:provider/callback',
    async (request, reply) => {
      if (!isOAuthProvider(request.params.provider)) {
        return reply.code(404).send({ error: 'provider_not_available' });
      }
      const params = formParams(request.body);
      return handleCallback(request, reply, request.params.provider, params.state ?? '', params);
    },
  );

  /**
   * Exchange the one-time callback code for the session token. Rate-limited and
   * single-use: the code is consumed in the same statement that returns it.
   */
  app.post<{ Body: { code?: string } }>('/api/auth/oauth/exchange', async (request, reply) => {
    const ipLimit = consumeRateLimit(`oauth-exchange:ip:${request.ip}`, 120, 15 * 60_000);
    if (!ipLimit.ok) return sendRateLimited(reply, ipLimit.retryAfter);
    const rawCode = typeof request.body?.code === 'string' ? request.body.code.trim() : '';
    const consumed = await consumeLoginCode(rawCode);
    if (!consumed) return reply.code(400).send({ error: 'invalid_code' });
    const profile = await getProfile(consumed.userId);
    if (!profile) return reply.code(401).send({ error: 'invalid_code' });
    return {
      token: signToken(app, consumed.userId, profile.token_version),
      user: { id: consumed.userId, email: profile.email },
      profile,
      redirect: consumed.redirectPath,
    };
  });
};
