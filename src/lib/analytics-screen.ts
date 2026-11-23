const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Stable, non-identifying screen name for analytics: drop the locale prefix and
 * replace ids with `:id`, so `/<locale>/queues/<uuid>` reports `queues/:id`
 * instead of shipping an entity identifier to Google.
 */
export function analyticsScreenName(pathname: string, locale?: string | null): string {
  const parts = pathname.split('/').filter(Boolean);
  if (locale && parts[0] === locale) parts.shift();
  if (parts.length === 0) return 'home';
  return parts.map((part) => (UUID.test(part) || /^\d+$/.test(part) ? ':id' : part)).join('/');
}
