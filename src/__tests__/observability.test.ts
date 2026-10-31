import { scrubEvent, scrubString, scrubUrl } from '../../backend/src/shared/observability';
import { initClientSentry, sentryEnabled, wrapRootLayout } from '@/lib/sentry';

function FakeRoot() {
  return null;
}

describe('client observability', () => {
  it('is inert when no Sentry DSN is configured', () => {
    expect(initClientSentry()).toBe(false);
    expect(sentryEnabled()).toBe(false);
    expect(wrapRootLayout(FakeRoot)).toBe(FakeRoot);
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
