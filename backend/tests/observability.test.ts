import { describe, expect, it, vi } from 'vitest';

import { WORKER_NAMES, createHeartbeatSender } from '../src/lib/heartbeat-core';
import {
  scrubEvent,
  scrubLog,
  scrubString,
  scrubUrl,
  scrubValue,
} from '../src/shared/observability';

describe('observability scrubbing', () => {
  it('strips query strings, tokens and emails from free text', () => {
    const text =
      'GET https://api.attnd.io/api/verify?token=abc123&email=user@example.com failed ' +
      'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature';
    const scrubbed = scrubString(text);
    expect(scrubbed).not.toContain('token=abc123');
    expect(scrubbed).not.toContain('user@example.com');
    expect(scrubbed).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(scrubbed).toContain('https://api.attnd.io/api/verify');
    expect(scrubbed).toContain('Bearer [token]');
    // A plain-text address (not inside a URL query) is redacted in place.
    expect(scrubString('sent to user@example.com')).toBe('sent to [email]');
  });

  it('keeps the route and drops the query from a request URL', () => {
    expect(scrubUrl('/api/attendance/registrations/r_1?code=secret#frag')).toBe(
      '/api/attendance/registrations/r_1',
    );
  });

  it('redacts sensitive keys recursively and survives deep structures', () => {
    const scrubbed = scrubValue({
      token: 'abc',
      nested: { password: 'hunter2', note: 'mail me at a@b.co' },
      list: [{ apiKey: 'k' }],
    }) as Record<string, unknown>;

    expect(scrubbed.token).toBe('[redacted]');
    const nested = scrubbed.nested as Record<string, unknown>;
    expect(nested.password).toBe('[redacted]');
    expect(nested.note).toBe('mail me at [email]');
    expect((scrubbed.list as Record<string, unknown>[])[0].apiKey).toBe('[redacted]');
  });

  it('drops user identity and request headers/bodies from an event', () => {
    const event = {
      message: 'Request failed for admin@attnd.io',
      user: { id: 'u1', email: 'admin@attnd.io' },
      request: {
        method: 'POST',
        url: '/api/payments/initiate?token=secret',
        headers: { authorization: 'Bearer x' },
        cookies: { session: 's' },
        data: { email: 'guest@example.com' },
      },
      exception: { values: [{ value: 'boom at /x?key=secret' }] },
      extra: { email: 'guest2@example.com' },
    };

    const safe = scrubEvent(event) as Record<string, unknown>;
    expect(safe.user).toBeUndefined();
    expect(safe.request).toEqual({ method: 'POST', url: '/api/payments/initiate' });
    expect(JSON.stringify(safe)).not.toContain('guest@example.com');
    expect(JSON.stringify(safe)).not.toContain('guest2@example.com');
    expect(JSON.stringify(safe)).not.toContain('admin@attnd.io');
    expect(JSON.stringify(safe)).not.toContain('token=secret');
    expect(JSON.stringify(safe)).toContain('[email]');
  });

  it('caps recursion so a cyclic event cannot hang the scrubber', () => {
    const cyclic: Record<string, unknown> = { name: 'root' };
    cyclic.self = cyclic;
    expect(() => scrubValue(cyclic)).not.toThrow();
    expect(JSON.stringify(scrubValue(cyclic))).toContain('[truncated]');
  });

  it('scrubs a structured log message and its pino attributes', () => {
    const log = scrubLog({
      level: 'warn',
      message: 'booking failed for guest@example.com at https://api.attnd.io/x?sig=abc',
      attributes: {
        msg: 'booking failed for guest@example.com',
        token: 'abc123',
        req: {
          method: 'POST',
          url: '/api/tickets/book',
          remoteAddress: '198.51.100.9',
          remotePort: 51234,
        },
      },
    });

    expect(log.level).toBe('warn');
    expect(log.message).toBe('booking failed for [email] at https://api.attnd.io/x');
    expect(log.attributes?.msg).toBe('booking failed for [email]');
    expect(log.attributes?.token).toBe('[redacted]');
    // Network identity is removed, not masked; routing context survives.
    expect(log.attributes?.req).toEqual({ method: 'POST', url: '/api/tickets/book' });
    expect(JSON.stringify(log)).not.toContain('guest@example.com');
    expect(JSON.stringify(log)).not.toContain('198.51.100.9');
  });

  it('drops bare ip binding keys from a log line', () => {
    const log = scrubLog({
      message: 'auth.login_failed',
      attributes: { ip: '203.0.113.7', emailHash: 'nope', reason: 'bad_password' },
    });
    expect(log.attributes).toEqual({ emailHash: 'nope', reason: 'bad_password' });
  });
});

describe('heartbeat sender', () => {
  it('covers every in-process scheduler, including webhook delivery', () => {
    expect(WORKER_NAMES).toEqual(
      expect.arrayContaining(['reminders', 'freedSlots', 'subscriptionPayments', 'aiJobs', 'webhooks']),
    );
  });

  it('does nothing when a worker has no URL', async () => {
    const fetchImpl = vi.fn();
    const send = createHeartbeatSender({ urls: {}, fetchImpl: fetchImpl as never });
    await expect(send('reminders')).resolves.toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('pings the worker URL and reports failure to <url>/fail', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true });
    const send = createHeartbeatSender({
      urls: { reminders: 'https://uptime.example/hb/reminders' },
      fetchImpl: fetchImpl as never,
      minIntervalMs: 0,
    });

    await expect(send('reminders')).resolves.toBe(true);
    expect(fetchImpl).toHaveBeenLastCalledWith(
      'https://uptime.example/hb/reminders',
      expect.objectContaining({ method: 'GET' }),
    );

    await expect(send('reminders', 'fail')).resolves.toBe(true);
    expect(fetchImpl).toHaveBeenLastCalledWith(
      'https://uptime.example/hb/reminders/fail',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('throttles repeated pings inside the interval', async () => {
    let now = 1_000_000;
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true });
    const send = createHeartbeatSender({
      urls: { aiJobs: 'https://uptime.example/hb/ai' },
      fetchImpl: fetchImpl as never,
      minIntervalMs: 60_000,
      now: () => now,
    });

    await expect(send('aiJobs')).resolves.toBe(true);
    now += 30_000;
    await expect(send('aiJobs')).resolves.toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    now += 30_000;
    await expect(send('aiJobs')).resolves.toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('never throws when the monitor is unreachable', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('connect ECONNREFUSED'));
    const send = createHeartbeatSender({
      urls: { editorial: 'https://uptime.example/hb/editorial' },
      fetchImpl: fetchImpl as never,
      minIntervalMs: 0,
    });
    await expect(send('editorial')).resolves.toBe(false);
  });
});
