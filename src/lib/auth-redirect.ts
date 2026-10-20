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
