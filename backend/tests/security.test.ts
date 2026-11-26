import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetRateLimits } from '../src/lib/rate-limit';
import { auth, cleanupFixture, closeApp, createUser, getApp } from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

function emailHash(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

describe('API security hardening', () => {
  beforeEach(() => {
    resetRateLimits();
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('sets restrictive security headers on every response', async () => {
    const response = await (await getApp()).inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['permissions-policy']).toContain('camera=()');
    expect(response.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(response.headers['x-robots-tag']).toBe('noindex, nofollow');
    // HSTS is a production-only header; localhost must not be pinned.
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  it('serves a disallow-all robots.txt for the API host', async () => {
    const response = await (await getApp()).inject({ method: 'GET', url: '/robots.txt' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.body).toContain('Disallow: /');
  });

  it('marks credential-bearing responses as non-cacheable', async () => {
    const response = await (await getApp()).inject({ method: 'GET', url: '/api/auth/me' });
    expect(response.statusCode).toBe(401);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('never caches attendance RSVP responses carrying a guest token', async () => {
    const response = await (await getApp()).inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${randomUUID()}/rsvp`,
      payload: { rsvpStatus: 'going', firstName: 'Test', lastName: 'Guest' },
    });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('does not cache authenticated reads on unlisted paths', async () => {
    const response = await (await getApp()).inject({
      method: 'GET',
      url: '/api/me/places',
      headers: { authorization: 'Bearer invalid' },
    });
    expect(response.statusCode).toBe(401);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('allows Sentry trace headers through CORS preflight', async () => {
    const app = await buildApp({ logger: false, corsOrigin: 'https://attnd.io' });
    try {
      const response = await app.inject({
        method: 'OPTIONS',
        url: '/health',
        headers: {
          origin: 'https://attnd.io',
          'access-control-request-method': 'GET',
          'access-control-request-headers': 'authorization,sentry-trace,baggage',
        },
      });
      const allowed = response.headers['access-control-allow-headers'] ?? '';
      expect(allowed).toContain('sentry-trace');
      expect(allowed).toContain('baggage');
    } finally {
      await app.close();
    }
  });

  it('rejects a foreign Origin and allows an exact allowlisted one', async () => {
    const app: FastifyInstance = await buildApp({
      logger: false,
      corsOrigin: 'https://attnd.io,https://www.attnd.io',
    });
    try {
      const allowed = await app.inject({
        method: 'GET',
        url: '/health',
        headers: { origin: 'https://attnd.io' },
      });
      expect(allowed.headers['access-control-allow-origin']).toBe('https://attnd.io');

      const foreign = await app.inject({
        method: 'GET',
        url: '/health',
        headers: { origin: 'https://evil.example' },
      });
      expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  it('answers a login burst with 429 and a Retry-After hint', async () => {
    const app = await getApp();
    let last = await app.inject({ method: 'POST', url: '/api/auth/login', payload: {} });
    for (let index = 0; index < 51; index += 1) {
      last = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: `burst-${index}-${randomUUID()}@attndio.test`, password: 'wrongpass' },
      });
    }
    expect(last.statusCode).toBe(429);
    const body = last.json();
    expect(body.error).toBe('rate_limited');
    expect(body.retryAfter).toBeGreaterThan(0);
    expect(Number(last.headers['retry-after'])).toBe(body.retryAfter);
  });

  it('rate-limits email enumeration per IP', async () => {
    const app = await getApp();
    let last = await app.inject({
      method: 'POST',
      url: '/api/auth/email-exists',
      payload: { email: 'probe@attndio.test' },
    });
    for (let index = 0; index < 31; index += 1) {
      last = await app.inject({
        method: 'POST',
        url: '/api/auth/email-exists',
        payload: { email: `probe-${index}@attndio.test` },
      });
    }
    expect(last.statusCode).toBe(429);
    expect(last.json().retryAfter).toBeGreaterThan(0);
  });

  it('rate-limits guest RSVP attempts per identity', async () => {
    const app = await getApp();
    const email = `rsvp-${randomUUID()}@attndio.test`;
    let last = await app.inject({ method: 'POST', url: '/api/attendance/occurrences/x/rsvp' });
    for (let index = 0; index < 11; index += 1) {
      last = await app.inject({
        method: 'POST',
        url: `/api/attendance/occurrences/${randomUUID()}/rsvp`,
        payload: { rsvpStatus: 'going', firstName: 'Test', lastName: 'Guest', email },
      });
    }
    expect(last.statusCode).toBe(429);
    expect(last.json().error).toBe('rate_limited');
  });

  it('rate-limits invitation redemption per account', async () => {
    const app = await getApp();
    const user = await createUser(`invite-${randomUUID()}@attndio.test`);
    ids.userIds.push(user.id);
    let last = await app.inject({
      method: 'POST',
      url: '/api/invitations/redeem',
      payload: { token: randomUUID() },
      headers: auth(user.token),
    });
    for (let index = 0; index < 21; index += 1) {
      last = await app.inject({
        method: 'POST',
        url: '/api/invitations/redeem',
        payload: { token: randomUUID() },
        headers: auth(user.token),
      });
    }
    expect(last.statusCode).toBe(429);
    expect(last.json().error).toBe('rate_limited');
  });

  it('audits failed logins without the password, token or raw email', async () => {
    const lines: string[] = [];
    const app = await buildApp({
      logger: true,
      logStream: { write: (message: string) => lines.push(message) },
    });
    const user = await createUser(`audit-${randomUUID()}@attndio.test`);
    ids.userIds.push(user.id);
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: user.email, password: 'definitely-wrong-password' },
      });
      expect(response.statusCode).toBe(401);
      const serialized = lines.join('\n');
      expect(serialized).toContain('auth.login_failed');
      expect(serialized).toContain(emailHash(user.email));
      expect(serialized).not.toContain(user.email);
      expect(serialized).not.toContain('definitely-wrong-password');
    } finally {
      await app.close();
    }
  });
});
