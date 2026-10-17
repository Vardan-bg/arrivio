import { config } from '../config';

/**
 * Absolute web URL for a public route. Public routes are locale-prefixed
 * (`/[locale]/...`) and the static export only emits those pages, so a link
 * without a locale 404s in the browser. Use the entity's own locale (`en` when
 * it has none) so the recipient lands on a page that exists.
 */
export function webUrl(locale: string | null | undefined, path: string): string {
  const lang = locale && locale.trim() ? locale : 'en';
  return `${config.appWebUrl}/${lang}${path.startsWith('/') ? path : `/${path}`}`;
}
