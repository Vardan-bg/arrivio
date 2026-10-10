/** Public site origin used for canonical/og:url/sitemap. Set per environment. */
export const SITE_URL = (
  process.env.EXPO_PUBLIC_SITE_URL ?? 'https://arrivio.app'
).replace(/\/$/, '');

/** Build an absolute URL from a site-relative path. */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * Localized path: the public site puts the locale first.
 * `localizedPath('hy', '/org/123')` -> '/hy/org/123'; the home path is '/hy'.
 */
export function localizedPath(locale: string, path: string): string {
  const clean = path === '/' || path === '' ? '' : path.startsWith('/') ? path : `/${path}`;
  return `/${locale}${clean}`;
}

export function localizedUrl(locale: string, path: string): string {
  return absoluteUrl(localizedPath(locale, path));
}
