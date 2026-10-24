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
