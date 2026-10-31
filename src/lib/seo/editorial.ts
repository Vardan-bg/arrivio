import {
  EDITORIAL_AUTHOR,
  editorialLocation,
  editorialText,
  editorialNarrativeSentences,
  type EditorialEvent,
} from '@/lib/editorial';
import { generateSeo } from './generator';
import { localizedUrl } from './site';
import type { SeoMeta } from './types';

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
