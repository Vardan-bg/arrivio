import { Platform } from 'react-native';

import { lhref } from '@/lib/i18n/href';
import { SITE_URL } from '@/lib/seo/site';

/**
 * Origin for links copied from the app. On web it is the page's own host (so a
 * preview/local build copies a working link); on native it is the configured
 * public site, because there is no meaningful window origin.
 */
export function publicOrigin(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return SITE_URL;
}

/** Absolute localized URL for a public page path. */
export function publicPageUrl(path: string, locale?: string): string {
  return `${publicOrigin()}${lhref(path, locale)}`;
}

/**
 * Short share alias for a queue (G9). The UUID route stays canonical; this
 * alias resolves client-side and is deliberately noindex.
 */
export function queueShortUrl(publicCode: string, locale?: string): string {
  return publicPageUrl(`/q/${encodeURIComponent(publicCode)}`, locale);
}
