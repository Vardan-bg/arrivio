import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fastifyJwt, { type TokenOrHeader } from '@fastify/jwt';
import fp from 'fastify-plugin';

import { config } from '../config';
import { currentTokenVersion } from '../lib/session-version';
import { getJwkPem } from '../lib/jwks';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; aud?: string; role?: string; ver?: number };
    user: { sub: string; aud?: string; role?: string; ver?: number };
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    requireAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    optionalAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
  interface FastifyRequest {
    userId: string;
  }
}

/**
 * Supabase Auth (GoTrue) issues ES256 JWTs keyed by `kid`. The backend
 * verifies them against the project JWKS endpoint (cache + rotation via
 * `getJwkPem`). Legacy HS256 tokens (and setups without SUPABASE_JWKS_URL)
 * fall back to the project JWT secret. Only the `sub` claim is trusted as
 * the user id.
 */
export const authPlugin = fp(async (app: FastifyInstance) => {
  await app.register(fastifyJwt, {
    decode: { complete: true },
    secret: async (_request: FastifyRequest, tokenOrHeader: TokenOrHeader) => {
      const kid =
        tokenOrHeader && typeof tokenOrHeader === 'object' && 'header' in tokenOrHeader
          ? tokenOrHeader.header.kid
          : undefined;
 if (kid && config.supabaseJwksUrl) {
   return getJwkPem(config.supabaseJwksUrl, kid);
 }
 return config.authJwtSecret || config.supabaseJwtSecret;
    },
  });

  app.decorate('requireAuth', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.code(401).send({ error: 'Unauthorized' });
    }
    const sub = request.user?.sub;
    if (!sub) {
      return reply.code(401).send({ error: 'Unauthorized' });
    }
    // Password reset/change increments the version. Missing `ver` = tokens
    // issued before the feature; treat them as version 0.
    const version = await currentTokenVersion(sub);
    if (version === null) {
      return reply.code(401).send({ error: 'Unauthorized' });
    }
    if ((request.user?.ver ?? 0) !== version) {
      return reply.code(401).send({ error: 'session_expired' });
    }
    request.userId = sub;
  });

  /**
   * For routes that serve both anonymous and signed-in callers: sets
   * `request.userId` when a valid token is present, otherwise leaves it empty
   * and continues. Never rejects.
   */
  app.decorate('optionalAuth', async (request: FastifyRequest) => {
    try {
      await request.jwtVerify();
    } catch {
      request.userId = '';
      return;
    }
    const sub = request.user?.sub ?? '';
    if (sub) {
      const version = await currentTokenVersion(sub);
      if (version === null || (request.user?.ver ?? 0) !== version) {
        request.userId = '';
        return;
      }
    }
    request.userId = sub;
  });
});
