import { lhref } from '@/lib/i18n/href';

/**
 * Sign-in URL that remembers where the visitor was. `pathname` is the resolved
 * app path (including the locale), so after a successful sign-in we can navigate
 * straight back instead of dropping the user on the home page.
 */
export function signInHref(pathname: string | null | undefined): string {
  const base = lhref('/sign-in');
  const target =
    pathname && pathname.startsWith('/') && !pathname.startsWith('//') ? pathname : '/';
  return `${base}?redirect=${encodeURIComponent(target)}`;
}

/** Only same-origin absolute paths are allowed as a post-login destination. */
export function safeRedirectPath(value: string | string[] | undefined | null): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return null;
  return raw;
}

/**
 * Marker carried in the OAuth `redirect` path (stored server-side with the
 * state) so the callback can apply an intent the provider round trip would
 * otherwise lose — e.g. "the person signed up from the Business tab".
 * Kept out of the final navigation path.
 */
export function withAuthIntent(path: string, intent: string): string {
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}intent=${encodeURIComponent(intent)}`;
}

export function splitAuthIntent(path: string | null | undefined): {
  path: string;
  intent: string | null;
} {
  const raw = typeof path === 'string' && path.startsWith('/') ? path : '/';
  const queryIndex = raw.indexOf('?');
  if (queryIndex === -1) return { path: raw, intent: null };
  const base = raw.slice(0, queryIndex);
  const pairs = raw
    .slice(queryIndex + 1)
    .split('&')
    .filter(Boolean)
    .map((pair) => {
      const at = pair.indexOf('=');
      return at === -1 ? [pair, ''] : [pair.slice(0, at), pair.slice(at + 1)];
    });
  const intentPair = pairs.find(([key]) => key === 'intent');
  const kept = pairs.filter(([key]) => key !== 'intent');
  const intent = intentPair ? decodeURIComponent(intentPair[1]) || null : null;
  const query = kept.map(([key, value]) => (value ? `${key}=${value}` : key)).join('&');
  return { path: query ? `${base}?${query}` : base, intent };
}

/** Email-format hint for the sign-in form; queue access requires the DB binding. */
export function monitorEmailMatchesQueue(
  email: string | null | undefined,
  queueId: string | null | undefined,
): boolean {
  if (!email || !queueId) return false;
  const normalized = email.trim().toLowerCase();
  const prefix = queueId.trim().toLowerCase().slice(0, 8);
  return normalized === `qm-${prefix}@attnd.io` || normalized === `qm-${prefix}@arrivio.app`;
}

/**
 * Post-login destination for a monitor account. Keep the requested monitor URL
 * (including its locale and /printer suffix) only when it points at this
 * account's queue; otherwise use the current locale's monitor console.
 */
export function monitorRedirectPath(queueId: string, redirect?: string | string[] | null): string {
  const target = safeRedirectPath(redirect);
  const match = target?.match(/^\/[^/?#]+\/monitor\/([^/?#]+)(?:[/?#]|$)/);
  if (match?.[1] === queueId) return target!;
  return `${lhref('')}/monitor/${queueId}`;
}
