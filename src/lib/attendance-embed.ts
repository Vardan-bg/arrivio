import { SITE_URL } from '@/lib/seo/site';

/** Public embed URL for one attendance date. */
export function attendanceEmbedUrl(eventId: string, locale = 'en'): string {
  return `${SITE_URL}/${locale}/embed/event?eventId=${encodeURIComponent(eventId)}`;
}

/** Copy-paste iframe snippet. Height is a sensible default; the frame scrolls. */
export function attendanceEmbedSnippet(
  eventId: string,
  locale = 'en',
  title = 'Event registration',
): string {
  return `<iframe src="${attendanceEmbedUrl(eventId, locale)}" title="${title}" width="100%" height="640" style="border:0;width:100%;max-width:720px" loading="lazy" referrerpolicy="no-referrer"></iframe>`;
}
