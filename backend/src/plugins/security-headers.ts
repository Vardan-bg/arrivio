import type { FastifyInstance } from 'fastify';
import fastifyPlugin from 'fastify-plugin';

/**
 * Security headers for the JSON API (helmet equivalent, without pulling a
 * dependency that mostly targets HTML responses).
 *
 * The API never returns documents, so the CSP is maximally restrictive:
 * nothing may be loaded and the response may not be framed. HSTS is emitted
 * only in production; browsers ignore it over plain HTTP anyway, but sending it
 * in local development would poison localhost for the developer.
 */

const API_CSP =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Responses on these paths carry credentials, tokens or guest recovery links. */
const NO_STORE_PREFIXES = [
  '/api/auth',
  '/api/account',
  '/api/invitations',
  // RSVP responses (and the occurrence feed) can carry a guest `manageToken`.
  '/api/attendance/occurrences',
  '/api/attendance/registrations',
];

export const securityHeaders = fastifyPlugin(async (app: FastifyInstance) => {
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');
    reply.header('Cross-Origin-Resource-Policy', 'same-site');
    reply.header('Content-Security-Policy', API_CSP);
    // The API subdomain belongs to the same Search Console domain property;
    // JSON endpoints (especially OAuth start redirects) must never be treated
    // as indexable pages.
    reply.header('X-Robots-Tag', 'noindex, nofollow');
    if (process.env.NODE_ENV === 'production') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    // Authenticated responses may contain personal data on paths not listed
    // above (places, clients, offers, tickets, admin reads), so never cache
    // anything carrying a bearer token.
    if (
      request.headers.authorization ||
      NO_STORE_PREFIXES.some((prefix) => request.url.startsWith(prefix))
    ) {
      reply.header('Cache-Control', 'no-store');
    }
    return payload;
  });
});
