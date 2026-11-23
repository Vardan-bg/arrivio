import { getCurrentLocale } from '@/lib/i18n/current';

/**
 * Build a locale-prefixed app URL from a locale-less path. Also accepts the
 * legacy `/(app)/user/...` and `/attendance/...` shapes so older call sites keep
 * working after the public tree moved under `/[locale]`.
 *
 * `locale` should be passed wherever the href is *rendered* into a public page:
 * the module mirror only tracks the client, so during static export every
 * locale would otherwise bake `/en/...` links into its prerendered HTML.
 */
export function lhref(path: string, locale?: string): string {
  const active = locale || getCurrentLocale();
  let p = path;
  // `''` is the bare locale prefix used by `${lhref('')}/owner` call sites; it
  // has no trailing slash. Real home links get one: the host 308-redirects
  // `/en` to `/en/`, so internal links must name the final URL.
  const prefixOnly = p === '';
  if (p === '/(app)/user') p = '/';
  else if (p.startsWith('/(app)/user/')) p = p.slice('/(app)/user'.length);
  else if (p.startsWith('/(app)/')) p = p.slice('/(app)'.length);
  else if (p.startsWith('/attendance/')) p = '/events/' + p.slice('/attendance/'.length);
  if (!p.startsWith('/')) p = `/${p}`;
  if (p === '/') return `/${active}${prefixOnly ? '' : '/'}`;
  return `/${active}${p}`;
}

/**
 * True when `pathname` is inside an app area (`owner`, `organizations`, …),
 * with or without the locale prefix. Boundary-aware: `/owner` and `/owner/x`
 * match, `/owners` does not.
 */
export function pathInArea(pathname: string, area: string): boolean {
  return [`/${area}`, `${lhref('')}/${area}`].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
