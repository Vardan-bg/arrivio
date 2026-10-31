/**
 * In-process sliding-window rate limiter for auth endpoints.
 *
 * This is intentionally small: one backend process is the current deployment
 * unit. If the API is scaled horizontally, replace the store with Postgres or
 * the edge/WAF (see O11) so limits are shared. Failures are closed: a full
 * bucket returns a retry hint instead of continuing.
 */
type Bucket = { hits: number[]; windowMs: number };

const buckets = new Map<string, Bucket>();
let lastPrune = 0;

/**
 * Each bucket prunes against its OWN window. Using the caller's window here
 * would delete a longer-lived bucket's history whenever a shorter-window
 * endpoint triggered the sweep (a login request would reset an hour-long
 * signup limit after 15 minutes).
 */
function prune(now: number) {
  if (now - lastPrune < 60_000) return;
  lastPrune = now;
  for (const [key, bucket] of buckets) {
    bucket.hits = bucket.hits.filter((at) => now - at < bucket.windowMs);
    if (bucket.hits.length === 0) buckets.delete(key);
  }
}

export type RateLimitResult = {
  ok: boolean;
  /** Seconds until the oldest hit leaves the window (rounded up). */
  retryAfter: number;
};

/** Minimal reply surface, so this module stays free of Fastify imports. */
export type RateLimitReply = {
  code(status: number): {
    header(name: string, value: string): { send(body: unknown): unknown };
  };
};

/**
 * Standard full-bucket response: 429 + the retry hint in both the body and the
 * `Retry-After` header (clients and edge proxies understand the latter).
 */
export function sendRateLimited(reply: RateLimitReply, retryAfter: number): unknown {
  return reply
    .code(429)
    .header('Retry-After', String(retryAfter))
    .send({ error: 'rate_limited', retryAfter });
}

export function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): RateLimitResult {
  if (!key || limit <= 0 || windowMs <= 0) return { ok: true, retryAfter: 0 };
  prune(now);
  const bucket = buckets.get(key) ?? { hits: [], windowMs };
  bucket.windowMs = windowMs;
  bucket.hits = bucket.hits.filter((at) => now - at < windowMs);
  if (bucket.hits.length >= limit) {
    const oldest = bucket.hits[0] ?? now;
    return {
      ok: false,
      retryAfter: Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000)),
    };
  }
  bucket.hits.push(now);
  buckets.set(key, bucket);
  return { ok: true, retryAfter: 0 };
}

/** Test helper. */
export function resetRateLimits(): void {
  buckets.clear();
  lastPrune = 0;
}
