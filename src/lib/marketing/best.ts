import en from '@/i18n/locales/en.json';

/**
 * The 2027 buyer guides are SEO articles. Their copy lives in `en.json` under
 * `best.articles.<slug>` (numbered objects instead of arrays, because the
 * translation feed walks plain objects only), so the Language panel counts them
 * and the AI locale jobs translate them like any other UI string.
 * Structure (which table cell is a link, where an article lives) stays in code
 * — links are product data, not translatable copy.
 */
export type BestSlug =
  | 'queue-management-2027'
  | 'appointment-booking-2027'
  | 'event-registration-2027'
  | 'waitwhile-alternatives-2027'
  | 'qminder-alternatives-2027';

export type BestArticleMeta = {
  slug: BestSlug;
  path: string;
};

export type BestTableShape = {
  headers: Record<string, string>;
  rows: Record<string, Record<string, string>>;
};

export type BestSectionShape = {
  heading: string;
  paragraphs?: Record<string, string>;
  bullets?: Record<string, string>;
  table?: BestTableShape;
};

export type BestFaqShape = {
  question: string;
  answer: string;
};

export type BestArticleShape = {
  title: string;
  description: string;
  h1: string;
  intro: string;
  cta: string;
  footnote?: string;
  sections: Record<string, BestSectionShape>;
  faqs: Record<string, BestFaqShape>;
};

const UPDATED_ISO = '2026-11-30';

export const BEST_ARTICLES: BestArticleMeta[] = (
  [
    'queue-management-2027',
    'appointment-booking-2027',
    'event-registration-2027',
    'waitwhile-alternatives-2027',
    'qminder-alternatives-2027',
  ] as BestSlug[]
).map((slug) => ({ slug, path: `/best/${slug}` }));

/** Tree path → href for table cells whose label is a link. */
const BEST_LINKS: Record<BestSlug, Record<string, string>> = {
  'queue-management-2027': {
    'sections.2.table.rows.0.0': 'https://www.qminder.com',
    'sections.2.table.rows.1.0': 'https://queueapp.us',
    'sections.2.table.rows.2.0': '/',
    'sections.2.table.rows.3.0': 'https://waitwhile.com',
    'sections.2.table.rows.4.0': 'https://www.qless.com',
    'sections.2.table.rows.5.0': 'https://www.qmatic.com',
  },
  'appointment-booking-2027': {
    'sections.2.table.rows.0.0': 'https://acuityscheduling.com',
    'sections.2.table.rows.1.0': 'https://queueapp.us',
    'sections.2.table.rows.2.0': '/',
    'sections.2.table.rows.3.0': 'https://calendly.com',
    'sections.2.table.rows.4.0': 'https://squareup.com/appointments',
    'sections.2.table.rows.5.0': 'https://booksy.com/business',
  },
  'event-registration-2027': {
    'sections.2.table.rows.0.0': 'https://www.bizzabo.com',
    'sections.2.table.rows.1.0': 'https://queueapp.us',
    'sections.2.table.rows.2.0': '/',
    'sections.2.table.rows.3.0': 'https://www.eventbrite.com',
    'sections.2.table.rows.4.0': 'https://luma.com',
    'sections.2.table.rows.5.0': 'https://www.tickettailor.com',
    'sections.2.table.rows.6.0': 'https://www.google.com/forms/about/',
  },
  'waitwhile-alternatives-2027': {
    'sections.2.table.rows.0.0': 'https://www.qminder.com',
    'sections.2.table.rows.1.0': 'https://queueapp.us',
    'sections.2.table.rows.2.0': '/',
    'sections.2.table.rows.3.0': 'https://waitwellsoftware.com',
    'sections.2.table.rows.4.0': 'https://www.qless.com',
    'sections.2.table.rows.5.0': 'https://skiplino.com',
  },
  'qminder-alternatives-2027': {
    'sections.2.table.rows.0.0': 'https://waitwellsoftware.com',
    'sections.2.table.rows.1.0': 'https://queueapp.us',
    'sections.2.table.rows.2.0': '/',
    'sections.2.table.rows.3.0': 'https://waitwhile.com',
    'sections.2.table.rows.4.0': 'https://www.qless.com',
    'sections.2.table.rows.5.0': 'https://qwaiting.com',
  },
};

const SHAPES = en.best.articles as unknown as Record<string, BestArticleShape>;

export function bestArticle(slug: string): BestArticleMeta | null {
  return BEST_ARTICLES.find((article) => article.slug === slug) ?? null;
}

/** English source shape for an article — the render walker iterates it and
 *  renders each leaf through `t()`; the copy itself comes from the locale. */
export function bestShape(slug: string): BestArticleShape | null {
  return SHAPES[slug] ?? null;
}

/** i18n key of one article tree path (`sections.0.heading`, `faqs.1.answer`). */
export function bestKey(slug: string, path?: string): string {
  return path ? `best.articles.${slug}.${path}` : `best.articles.${slug}`;
}

/** Link target for a table cell, when its label is clickable. */
export function bestLink(slug: string, path: string): string | null {
  return BEST_LINKS[slug as BestSlug]?.[path] ?? null;
}

/** Index keys of a numbered locale object, in document order. */
export function orderedKeys(node: Record<string, unknown> | undefined): string[] {
  return Object.keys(node ?? {}).sort((a, b) => Number(a) - Number(b));
}

/** The guide's Last-updated date, in the reader's locale. */
export function bestUpdated(locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
      new Date(`${UPDATED_ISO}T00:00:00Z`),
    );
  } catch {
    return UPDATED_ISO;
  }
}
