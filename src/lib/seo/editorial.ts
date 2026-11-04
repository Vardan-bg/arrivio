import {
  EDITORIAL_AUTHOR,
  editorialLocation,
  editorialText,
  editorialNarrativeSentences,
  editorialCountryName,
  normalizeEditorialSentence,
  type EditorialEvent,
} from '@/lib/editorial';
import { generateSeo } from './generator';
import { localizedUrl } from './site';
import type { PublicMarkdownDocument, SeoMeta } from './types';

export function editorialSeo(event: EditorialEvent, locale: string, exported: string[]): SeoMeta {
  const text = editorialText(event, locale);
  const location = editorialLocation(event, locale);
  const description = editorialNarrativeSentences(text, locale).join(' ');
  const path = `/news/${event.id}`;
  const locales = Object.keys(event.translations).filter((l) =>
    (exported.length ? exported : ['en']).includes(l),
  );
  const canonical = localizedUrl(locales.includes(locale) ? locale : 'en', path);
  const meta = generateSeo({
    entity: { kind: 'static', path, name: text.title, description },
    locale,
    availableLocales: exported,
  });
  return {
    ...meta,
    canonical,
    robots:
      event.status === 'published' && event.is_indexable !== false && locales.includes(locale)
        ? 'index,follow'
        : 'noindex,follow',
    alternates: [
      ...locales.map((l) => ({ hreflang: l, href: localizedUrl(l, path) })),
      ...(locales.includes('en')
        ? [{ hreflang: 'x-default', href: localizedUrl('en', path) }]
        : []),
    ],
    og: { ...meta.og, url: canonical, type: 'article' },
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: text.title,
        description,
        url: canonical,
        inLanguage: locale,
        datePublished: event.published_at,
        dateModified: event.updated_at,
        author: { '@type': 'Person', name: EDITORIAL_AUTHOR },
        publisher: { '@type': 'Organization', name: 'attnd.io' },
        about: {
          '@type': 'Event',
          name: text.title,
          startDate: event.facts.start,
          ...(event.facts.end ? { endDate: event.facts.end } : {}),
          location: {
            '@type': 'Place',
            name: location.address ?? location.city ?? event.facts.country,
            address: {
              '@type': 'PostalAddress',
              addressCountry: event.country_code,
              ...(location.city ? { addressLocality: location.city } : {}),
              ...(location.address ? { streetAddress: location.address } : {}),
            },
          },
          sameAs: event.facts.officialUrl,
        },
      },
    ],
  };
}

/** Publish only the narrative and facts shown by the public editorial page. */
export function editorialMarkdownDocument(
  event: EditorialEvent,
  locale: string,
  meta: SeoMeta,
): PublicMarkdownDocument {
  const text = editorialText(event, locale);
  const location = editorialLocation(event, locale);
  const facts: PublicMarkdownDocument['facts'] = [];
  const description = editorialNarrativeSentences(text, locale).join(' ');
  const add = (key: string, value: string | null | undefined) => {
    if (value?.trim()) facts.push({ key, value: value.trim() });
  };
  add('description', description);
  add('author', EDITORIAL_AUTHOR);
  add('publishedAt', event.published_at);
  add('modifiedAt', event.updated_at);
  add('startsAt', event.facts.start);
  add('endsAt', event.facts.end);
  add(
    'location',
    [location.address, location.city, editorialCountryName(event.country_code, locale)]
      .filter(Boolean)
      .join(', '),
  );
  add('organizer', event.facts.organizer);
  add('officialUrl', event.facts.officialUrl);
  add('sourceUrl', event.facts.sourceUrl);
  // Highlights are a separate visible detail only when they do not repeat prose.
  if (
    text.highlights &&
    !description
      .toLocaleLowerCase(locale)
      .includes(normalizeEditorialSentence(text.highlights).toLocaleLowerCase(locale))
  )
    add('highlights', text.highlights);
  return {
    schemaVersion: 1,
    kind: 'editorial',
    url: meta.canonical,
    locale,
    sourceLocale: event.facts.sourceLanguage ?? 'en',
    title: text.title,
    eligible: meta.robots === 'index,follow' && Boolean(event.translations[locale]),
    facts,
  };
}
