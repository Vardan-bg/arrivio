/** Runtime-free contract shared by the importer, native/web UI and static export. */
export const EDITORIAL_AUTHOR = 'Tanchez V.';
export const EDITORIAL_FIELDS = [
  'importance',
  'audience',
  'category',
  'topic',
  'highlights',
  'why',
] as const;
export type EditorialText = {
  title: string;
  sentences: string[];
  importance?: 'low' | 'moderate' | 'high' | 'major';
  audience?: string;
  category?: string;
  topic?: string;
  why?: string;
  highlights?: string;
};
export type EditorialFacts = {
  title: string;
  description: string;
  country: string;
  city?: string;
  address?: string;
  organizer?: string;
  start: string;
  end?: string;
  officialUrl: string;
  sourceUrl: string;
  sourceId?: string;
  /** A stage/session belongs to an edition; never generate it as a separate article. */
  isComponent?: boolean;
  parentSourceUrl?: string;
  parentSourceId?: string;
  cancelled?: boolean;
};
export type EditorialEvent = {
  id: string;
  country_code: string;
  facts: EditorialFacts;
  category: string;
  topic: string;
  translations: Record<string, EditorialText>;
  status: 'draft' | 'published' | 'disabled';
  published_at: string | null;
  updated_at: string;
};
export type EditorialCountry = {
  code: string;
  name: string;
  population: number | null;
  population_year: number;
  quota: number;
  locales: string[];
  enabled: boolean;
  published_count: number;
};

export function editorialEstimate(
  countries: Pick<EditorialCountry, 'quota' | 'published_count' | 'enabled'>[],
  dailyLimit: number,
) {
  const remaining = countries
    .filter((c) => c.enabled)
    .reduce((sum, c) => sum + Math.max(0, c.quota - c.published_count), 0);
  return { remaining, days: dailyLimit > 0 ? Math.ceil(remaining / dailyLimit) : null };
}

export function populationQuota(population: number): number {
  if (!Number.isFinite(population) || population < 0) throw new Error('invalid_population');
  if (population < 100_000) return 1;
  if (population >= 100_000_000) return 20;
  return 1 + Math.floor((19 * Math.log10(population / 100_000)) / 3);
}

export function editorialText(event: EditorialEvent, locale: string): EditorialText {
  return event.translations[locale] ?? event.translations.en;
}

/** Date-only values stay date-only: never turn unknown local time into midnight UTC. */
export function formatEditorialDate(value: string, locale: string): string {
  return new Date(`${value.slice(0, 10)}T12:00:00Z`).toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function editorialCalendar(event: EditorialEvent, locale: string): string {
  const escape = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&');
  const date = (key: string, value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? `${key};VALUE=DATE:${value.replace(/-/g, '')}`
      : `${key}:${new Date(value)
          .toISOString()
          .replace(/[-:]/g, '')
          .replace(/\.\d{3}Z$/, 'Z')}`;
  const text = editorialText(event, locale);
  const end = event.facts.end;
  const endLine = end
    ? date(
        'DTEND',
        end.length === 10
          ? new Date(Date.parse(`${end}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10)
          : end,
      )
    : null;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//attnd.io//Editorial//EN',
    'BEGIN:VEVENT',
    `UID:editorial-${event.id}@attnd.io`,
    date('DTSTAMP', event.updated_at),
    date('DTSTART', event.facts.start),
    ...(endLine ? [endLine] : []),
    `SUMMARY:${escape(text.title)}`,
    `DESCRIPTION:${escape(text.sentences.join(' '))}`,
    `LOCATION:${escape([event.facts.address, event.facts.city, event.facts.country].filter(Boolean).join(', '))}`,
    `URL:${escape(event.facts.officialUrl)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  // RFC 5545 limits physical lines to 75 octets (including continuation spaces).
  return (
    lines
      .flatMap((line) => {
        const folded: string[] = [];
        let part = '';
        let bytes = 0;
        for (const character of line) {
          const size = new TextEncoder().encode(character).length;
          if (bytes + size > 75) {
            folded.push(part);
            part = ' ';
            bytes = 1;
          }
          part += character;
          bytes += size;
        }
        folded.push(part);
        return folded;
      })
      .join('\r\n') + '\r\n'
  );
}
