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

/** Compare calendar dates in the display timezone, including DST and year boundaries. */
export function formatDateTimeRange(
  start: string | Date,
  end: string | Date,
  locale: string,
  timeZone = 'UTC',
): string {
  const from = new Date(start);
  const to = new Date(end);
  const calendar = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const sameDay = calendar.format(from) === calendar.format(to);
  const options: Intl.DateTimeFormatOptions = { timeZone, dateStyle: 'medium', timeStyle: 'short' };
  return `${from.toLocaleString(locale, options)} – ${to.toLocaleString(
    locale,
    sameDay ? { timeZone, hour: '2-digit', minute: '2-digit' } : options,
  )}`;
}
