/**
 * Error-reporting scrubbing shared by the API (`@sentry/node`) and the app
 * (`@sentry/react-native`).
 *
 * Both SDKs are configured to avoid PII up front (the app uses
 * `sendDefaultPii: false`; the API pins a restrictive v11 `dataCollection`),
 * but that is not enough for this product: URLs carry guest recovery
 * credentials and invitation tokens, request bodies can contain RSVP emails,
 * and exception messages occasionally embed a query string. This module removes
 * those before an event leaves the process.
 *
 * Keep it dependency-free and pure so it can run in the backend, the browser
 * bundle and a unit test without loading either SDK.
 */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const BEARER = /\b(bearer)\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g;
const SECRET_PARAM =
  /\b(token|key|secret|password|passcode|code|signature|dsn|apikey|api_key)=([^&\s"'<>]+)/gi;
const URL_WITH_QUERY = /(https?:\/\/[^\s"'<>?#]+)[?#][^\s"'<>]*/gi;

/** Keys whose values are never useful in an error report. */
const SENSITIVE_KEY =
  /(password|passwd|secret|token|authorization|cookie|api[-_]?key|dsn|credential|session)/i;

/** Remove query strings, credentials and emails from a free-form string. */
export function scrubString(value: string): string {
  return value
    .replace(URL_WITH_QUERY, '$1')
    .replace(EMAIL, '[email]')
    .replace(JWT, '[token]')
    .replace(BEARER, '$1 [token]')
    .replace(SECRET_PARAM, '$1=[redacted]');
}

/** Strip the query and fragment from a URL (keeping the route for context). */
export function scrubUrl(value: string): string {
  return value.split(/[?#]/, 1)[0];
}

/** Recursively scrub an event-like value. Depth is capped to survive cycles. */
export function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[truncated]';
  if (typeof value === 'string') return scrubString(value);
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      if (SENSITIVE_KEY.test(key)) {
        output[key] = '[redacted]';
        continue;
      }
      output[key] = scrubValue(nested, depth + 1);
    }
    return output;
  }
  return value;
}

/**
 * Sanitize a Sentry event before transport. Drops user identity and
 * headers/cookies/bodies entirely (they are never needed for triage) and
 * replaces the request URL with its route.
 */
export function scrubEvent<T extends object>(event: T): T {
  const input = event as Record<string, unknown>;
  const output: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(input)) {
    if (key === 'user' || key === 'request') continue;
    if (SENSITIVE_KEY.test(key)) {
      output[key] = '[redacted]';
      continue;
    }
    output[key] = scrubValue(value);
  }

  if (input.request && typeof input.request === 'object') {
    const raw = input.request as Record<string, unknown>;
    const request: Record<string, unknown> = {};
    if (typeof raw.method === 'string') request.method = raw.method;
    if (typeof raw.url === 'string') request.url = scrubUrl(raw.url);
    output.request = request;
  }

  return output as T;
}
