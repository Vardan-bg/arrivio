import { describe, expect, it, vi } from 'vitest';

const { init, fastifyIntegration, pinoIntegration } = vi.hoisted(() => ({
  init: vi.fn(),
  fastifyIntegration: vi.fn(() => ({ name: 'Fastify' })),
  pinoIntegration: vi.fn(() => ({ name: 'Pino' })),
}));

vi.mock('@sentry/node', () => ({
  init,
  fastifyIntegration,
  pinoIntegration,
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
      beforeSendLog: (log: {
        level: string;
        message: string;
        attributes: Record<string, unknown>;
      }) => { message: string; attributes: Record<string, unknown> };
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

  it('captures warn as logs and error/fatal as issues, never every level', async () => {
    const { initSentry } = await import('../src/lib/sentry');
    initSentry();

    expect(pinoIntegration).toHaveBeenCalledTimes(1);
    // The integration default is `trace..fatal` for logs and `[]` for errors:
    // both must be pinned or the dataset is flooded and real failures go unseen.
    expect(pinoIntegration).toHaveBeenCalledWith({
      error: { levels: ['error', 'fatal'] },
      log: { levels: ['warn'] },
    });
  });

  it('scrubs the log message and attributes (beforeSend does not run for logs)', async () => {
    const { initSentry } = await import('../src/lib/sentry');
    initSentry();

    const options = init.mock.calls[0][0] as {
      beforeSendLog: (log: {
        level: string;
        message: string;
        attributes: Record<string, unknown>;
      }) => { level: string; message: string; attributes: Record<string, unknown> };
    };

    const log = options.beforeSendLog({
      level: 'warn',
      message: 'login failed for user@example.com',
      attributes: {
        msg: 'login failed for user@example.com',
        token: 'abc123',
        req: { method: 'POST', url: '/api/auth/login', remoteAddress: '203.0.113.7' },
      },
    });

    expect(log.level).toBe('warn');
    expect(log.message).toBe('login failed for [email]');
    expect(JSON.stringify(log.attributes)).not.toContain('user@example.com');
    expect(log.attributes.token).toBe('[redacted]');
    expect(log.attributes.req).toEqual({ method: 'POST', url: '/api/auth/login' });
    expect(JSON.stringify(log.attributes)).not.toContain('203.0.113.7');
  });
});
