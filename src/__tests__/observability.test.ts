import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { scrubEvent, scrubString, scrubUrl } from '../../backend/src/shared/observability';
import { initClientSentry, sentryEnabled, wrapRootLayout } from '@/lib/sentry';

jest.mock('@sentry/react-native', () => ({
  init: jest.fn(),
  wrap: jest.fn(() => function SentryWrapped() {
    return null;
  }),
}));

function FakeRoot() {
  return null;
}

describe('client observability', () => {
  it('is inert when no Sentry DSN is configured', () => {
    expect(initClientSentry()).toBe(false);
    expect(sentryEnabled()).toBe(false);
    expect(wrapRootLayout(FakeRoot)).toBe(FakeRoot);
  });

  it('wraps during static rendering when a DSN is configured', () => {
    const original = process.env.EXPO_PUBLIC_SENTRY_DSN;
    process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@example.ingest.sentry.io/1';
    jest.resetModules();
    try {
      let wrapped: unknown;
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const sentry = require('@/lib/sentry') as typeof import('@/lib/sentry');
        wrapped = sentry.wrapRootLayout(FakeRoot);
      });
      // The wrapper must not depend on a browser-only Sentry.init() call.
      expect(wrapped).not.toBe(FakeRoot);
    } finally {
      if (original === undefined) delete process.env.EXPO_PUBLIC_SENTRY_DSN;
      else process.env.EXPO_PUBLIC_SENTRY_DSN = original;
      jest.resetModules();
    }
  });

  it('uses the same scrubbing rules as the backend', () => {
    expect(scrubUrl('/queues/1?code=abc')).toBe('/queues/1');
    expect(scrubString('mail user@example.com')).toBe('mail [email]');

    const event = scrubEvent({
      user: { email: 'user@example.com' },
      request: { method: 'GET', url: '/x?token=t', headers: { authorization: 'x' } },
      message: 'failed for user@example.com',
    }) as Record<string, unknown>;

    expect(event.user).toBeUndefined();
    expect(event.request).toEqual({ method: 'GET', url: '/x' });
    expect(JSON.stringify(event)).not.toContain('user@example.com');
  });
});

it('keeps the heavy native Sentry SDK out of the web entry', () => {
  const web = readFileSync(join(process.cwd(), 'src', 'lib', 'sentry.web.ts'), 'utf8');
  const loader = readFileSync(join(process.cwd(), 'src', 'lib', 'sentry-loader.web.ts'), 'utf8');
  expect(loader).toContain("import('@sentry/react')");
  expect(web).not.toMatch(/from ['"]@sentry\/react-native['"]/);
  expect(web).not.toMatch(/from ['"].*replay/);
});
