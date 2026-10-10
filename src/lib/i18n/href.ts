import { getCurrentLocale } from '@/lib/i18n/current';

/**
 * Build a locale-prefixed app URL from a locale-less path, translating the old
 * `/(app)/user/...` and `/attendance/...` shapes so existing call sites keep
 * working after the public tree moved under `/[locale]`.
 */
export function lhref(path: string): string {
  const locale = getCurrentLocale();
  let p = path;
  if (p === '/(app)/user') p = '/';
  else if (p.startsWith('/(app)/user/')) p = p.slice('/(app)/user'.length);
  else if (p.startsWith('/attendance/')) p = '/events/' + p.slice('/attendance/'.length);
  if (!p.startsWith('/')) p = `/${p}`;
  return `/${locale}${p === '/' ? '' : p}`;
}
