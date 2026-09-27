/**
 * Localized date + time without seconds, e.g. "Sep 27, 2026, 9:00 AM".
 * Use this instead of a bare `Date.prototype.toLocaleString()`, whose default
 * options include seconds.
 */
export function formatDateTime(value: string | number | Date, locales?: string | string[]): string {
  return new Date(value).toLocaleString(locales ?? [], {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
