/** Runtime-free contract shared by the importer, native/web UI and static export. */
export const EDITORIAL_AUTHOR = 'Tanchez V.';
export const EDITORIAL_FIELDS = [
  'importance',
  'audience',
  'category',
  'topic',
  'highlights',
  'why',
  'address',
  'city',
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
  address?: string;
  city?: string;
};

/** Remove a western full stop accidentally attached after localized terminal punctuation. */
export function normalizeEditorialSentence(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([।۔؟。！？])(?:\.+)$/u, '$1');
}

/** One visible paragraph; legacy context fields do not create extra sections or exceed three sentences. */
export function editorialNarrativeSentences(text: EditorialText, locale = 'en'): string[] {
  const split = (value?: string): string[] => {
    const clean = normalizeEditorialSentence(value ?? '');
    if (!clean) return [];
    let parts = [clean];
    if (typeof Intl.Segmenter === 'function') {
      try {
        parts = [...new Intl.Segmenter(locale, { granularity: 'sentence' }).segment(clean)]
          .map((part) => part.segment.trim())
          .filter(Boolean);
      } catch {
        /* Unknown locale: keep the already validated sentence readable. */
      }
    }
    return parts.map((part) =>
      /[.!?։\u0964\u06D4\u061F。！？]$/u.test(part) ? part : part + '.',
    );
  };
  const context = [split(text.why)[0], split(text.audience)[0]].filter((part): part is string =>
    Boolean(part),
  );
  return [...text.sentences.flatMap(split).slice(0, 3 - context.length), ...context].slice(0, 3);
}
export type EditorialFacts = {
  title: string;
  description: string;
  country: string;
  /** Actual page/listing language when known; used to translate location fields. */
  sourceLanguage?: string;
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
  sharedPage?: boolean;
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
  is_indexable?: boolean;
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
  return 2 + Math.floor(6 * Math.log10(population / 100_000));
}

export function halfYearEnd(day: string): string {
  const date = new Date(day + 'T00:00:00Z');
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + 6);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(originalDay, last));
  return date.toISOString().slice(0, 10);
}
export function editorialAttemptEstimate(
  countries: Pick<EditorialCountry, 'quota' | 'published_count' | 'enabled'>[],
  attempts: number,
  endsOn: string,
  autoPace: boolean,
  today = new Date().toISOString().slice(0, 10),
) {
  const remaining = editorialEstimate(countries, attempts).remaining;
  const daysLeft = Math.max(1, Math.ceil((Date.parse(endsOn) - Date.parse(today)) / 86400_000));
  const recommended = Math.min(100, Math.max(2, Math.ceil(remaining / daysLeft)));
  const effective = autoPace ? Math.max(attempts, recommended) : attempts;
  return {
    remaining,
    daysLeft,
    recommended,
    effective,
    days: effective > 0 ? Math.ceil(remaining / effective) : null,
  };
}

/** Open the provider's event editor; dates without a time remain all-day dates. */
export function editorialCalendarLink(
  event: EditorialEvent,
  locale: string,
  provider: 'google' | 'outlook',
): string {
  const text = editorialText(event, locale);
  const start = event.facts.start;
  const allDay = start.length === 10;
  // A date-only end does not establish a finish time for a timed event.
  const suppliedEnd = event.facts.end;
  const rawEnd = suppliedEnd && (allDay || suppliedEnd.length > 10) ? suppliedEnd : start;
  const end = allDay
    ? new Date(Date.parse(rawEnd.slice(0, 10) + 'T00:00:00Z') + 86400_000)
        .toISOString()
        .slice(0, 10)
    : rawEnd;
  const translated = editorialLocation(event, locale);
  const location = [translated.address, translated.city, event.facts.country]
    .filter(Boolean)
    .join(', ');
  if (provider === 'google') {
    const compact = (v: string) =>
      allDay
        ? v.replace(/-/g, '')
        : new Date(v)
            .toISOString()
            .replace(/[-:]/g, '')
            .replace(/\.\d{3}Z$/, 'Z');
    return (
      'https://calendar.google.com/calendar/render?' +
      new URLSearchParams({
        action: 'TEMPLATE',
        text: text.title,
        dates: compact(start) + '/' + compact(end),
        details: editorialNarrativeSentences(text, locale).join(' ') + '\n' + event.facts.officialUrl,
        location,
      })
    );
  }
  return (
    'https://outlook.live.com/calendar/0/deeplink/compose?' +
    new URLSearchParams({
      path: '/calendar/action/compose',
      rru: 'addevent',
      subject: text.title,
      startdt: start,
      enddt: end,
      allday: String(allDay),
      body: editorialNarrativeSentences(text, locale).join(' ') + '\n' + event.facts.officialUrl,
      location,
    })
  );
}

export function editorialText(event: EditorialEvent, locale: string): EditorialText {
  return event.translations[locale] ?? event.translations.en;
}

/** Display location uses the locale's translated fields, with raw source facts for legacy rows. */
export function editorialLocation(event: EditorialEvent, locale: string) {
  const text = editorialText(event, locale);
  return {
    address: text.address?.trim() || event.facts.address?.trim() || null,
    city: text.city?.trim() || event.facts.city?.trim() || null,
  };
}

/** True once the event has finished; date-only ends stay current through that whole day. */
export function editorialIsOutdated(event: EditorialEvent, now = new Date()): boolean {
  const end = event.facts.end ?? event.facts.start;
  if (end.length === 10) return end < now.toISOString().slice(0, 10);
  return Date.parse(end) < now.getTime();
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
  const location = editorialLocation(event, locale);
  const rawEnd = event.facts.end;
  const end =
    event.facts.start.length === 10
      ? rawEnd?.slice(0, 10)
      : rawEnd && rawEnd.length > 10
        ? rawEnd
        : undefined;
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
    `DESCRIPTION:${escape(editorialNarrativeSentences(text, locale).join(' '))}`,
    `LOCATION:${escape([location.address, location.city, event.facts.country].filter(Boolean).join(', '))}`,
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
