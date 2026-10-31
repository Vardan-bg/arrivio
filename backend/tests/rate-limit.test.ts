import { beforeEach, describe, expect, it } from 'vitest';

import { consumeRateLimit, resetRateLimits } from '../src/lib/rate-limit';

describe('consumeRateLimit', () => {
  beforeEach(() => resetRateLimits());

  it('blocks once the window is full and reports when it reopens', () => {
    expect(consumeRateLimit('login:ip:1', 2, 60_000, 0).ok).toBe(true);
    expect(consumeRateLimit('login:ip:1', 2, 60_000, 10_000).ok).toBe(true);
    const blocked = consumeRateLimit('login:ip:1', 2, 60_000, 20_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfter).toBe(40);

    expect(consumeRateLimit('login:ip:1', 2, 60_000, 60_001).ok).toBe(true);
  });

  it('keeps identities independent', () => {
    consumeRateLimit('login:email:a@example.test', 1, 15 * 60_000, 0);
    expect(consumeRateLimit('login:email:a@example.test', 1, 15 * 60_000, 1).ok).toBe(false);
    expect(consumeRateLimit('login:email:b@example.test', 1, 15 * 60_000, 1).ok).toBe(true);
  });

  it('does not let a shorter-window sweep reset a longer bucket', () => {
    const hour = 60 * 60_000;
    for (let index = 0; index < 10; index += 1) {
      expect(consumeRateLimit('signup:ip:1', 10, hour, index * 1_000).ok).toBe(true);
    }
    // A 15-minute endpoint triggers the pruning sweep 16 minutes later. The
    // signup bucket's own window is an hour, so all ten hits must still count.
    expect(consumeRateLimit('login:ip:1', 50, 15 * 60_000, 16 * 60_000).ok).toBe(true);
    expect(consumeRateLimit('signup:ip:1', 10, hour, 16 * 60_000).ok).toBe(false);
  });

  it('is a no-op for a disabled limit', () => {
    for (let index = 0; index < 100; index += 1) {
      expect(consumeRateLimit('disabled', 0, 60_000, index).ok).toBe(true);
    }
  });
});
