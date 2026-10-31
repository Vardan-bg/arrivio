import { describe, expect, it, vi } from 'vitest';

const { init, fastifyIntegration } = vi.hoisted(() => ({
  init: vi.fn(),
  fastifyIntegration: vi.fn(() => ({ name: 'Fastify' })),
}));

vi.mock('@sentry/node', () => ({
  init,
  fastifyIntegration,
  captureException: vi.fn(),
  flush: vi.fn().mockResolvedValue(true),
}));

vi.mock('../src/config', () => ({
  config: {
    sentry: {
      dsn: 'https://key@o1.ingest.sentry.io/42',
      environment: 'test',
      release: 'abc123',
      tracesSampleRate: 0.1,
    },
  },
}));

describe('sentry backend configuration', () => {
  it('pins the restrictive v11 data-collection defaults', async () => {
    const { initSentry } = await import('../src/lib/sentry');
    expect(initSentry()).toBe(true);
    expect(init).toHaveBeenCalledTimes(1);

    const options = init.mock.calls[0][0] as {
      dataCollection: Record<string, unknown>;
      sendDefaultPii?: unknown;
      environment: string;
      release: string;
      tracesSampleRate: number;
      beforeSend: (event: Record<string, unknown>) => Record<string, unknown>;
    };

    // v11 replaced sendDefaultPii with dataCollection and made the defaults more
    // permissive; every category that could carry customer data must be off.
    expect(options.sendDefaultPii).toBeUndefined();
    expect(options.dataCollection.userInfo).toBe(false);
    expect(options.dataCollection.cookies).toBe(false);
    expect(options.dataCollection.httpBodies).toEqual([]);
    expect(options.dataCollection.urlQueryParams).toMatchObject({ deny: expect.any(Array) });
    expect(options.dataCollection.databaseQueryData).toBe(false);
    expect(options.dataCollection.genAI).toEqual({ inputs: false, outputs: false });
    expect(options.dataCollection.queues).toBe(false);
    expect(options.environment).toBe('test');
    expect(options.release).toBe('abc123');
    expect(options.tracesSampleRate).toBe(0.1);

    const safe = options.beforeSend({
      user: { email: 'user@example.com' },
      request: { method: 'GET', url: '/x?token=secret', headers: { authorization: 'x' } },
      message: 'failed for user@example.com',
    });
    expect(safe.user).toBeUndefined();
    expect(safe.request).toEqual({ method: 'GET', url: '/x' });
    expect(JSON.stringify(safe)).not.toContain('user@example.com');
    expect(JSON.stringify(safe)).not.toContain('token=secret');
  });
});
