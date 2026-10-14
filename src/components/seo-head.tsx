import { createElement, type ReactNode } from 'react';
import { Platform } from 'react-native';
import Head from 'expo-router/head';

import { availableLocales } from '@/lib/seo/available-locales';
import { seoDataId } from '@/lib/seo/data-id';
import type { SeoMeta } from '@/lib/seo/types';

/**
 * Render a generated `SeoMeta` into the document head. Static export embeds it
 * in the delivered HTML; on native the head is a no-op. Uses `createElement`
 * with string tags so DOM elements type-check in an RN project.
 */
export function SeoHead({ meta }: { meta: SeoMeta }) {
  const children: ReactNode[] = [
    createElement('title', { key: 'title' }, meta.title),
    createElement('meta', { key: 'desc', name: 'description', content: meta.description ?? '' }),
    createElement('meta', { key: 'robots', name: 'robots', content: meta.robots }),
    createElement('link', { key: 'canonical', rel: 'canonical', href: meta.canonical }),
    createElement('meta', { key: 'oglocale', property: 'og:locale', content: meta.locale }),
    createElement('meta', { key: 'ogtitle', property: 'og:title', content: meta.og.title }),
    createElement('meta', {
      key: 'ogdesc',
      property: 'og:description',
      content: meta.og.description ?? '',
    }),
    createElement('meta', { key: 'ogurl', property: 'og:url', content: meta.og.url }),
    createElement('meta', { key: 'ogtype', property: 'og:type', content: meta.og.type }),
    createElement('meta', {
      key: 'ogsite',
      property: 'og:site_name',
      content: meta.og.siteName,
    }),
    createElement('meta', { key: 'twcard', name: 'twitter:card', content: meta.twitter.card }),
    createElement('meta', { key: 'twtitle', name: 'twitter:title', content: meta.twitter.title }),
    createElement('meta', {
      key: 'twdesc',
      name: 'twitter:description',
      content: meta.twitter.description ?? '',
    }),
  ];

  for (const alternate of meta.alternates) {
    children.push(
      createElement('link', {
        key: `alt-${alternate.hreflang}`,
        rel: 'alternate',
        hrefLang: alternate.hreflang,
        href: alternate.href,
      }),
    );
  }
  if (meta.og.image) {
    children.push(
      createElement('meta', { key: 'ogimage', property: 'og:image', content: meta.og.image }),
    );
    if (meta.og.imageWidth && meta.og.imageHeight) {
      children.push(
        createElement('meta', {
          key: 'ogimagew',
          property: 'og:image:width',
          content: String(meta.og.imageWidth),
        }),
        createElement('meta', {
          key: 'ogimageh',
          property: 'og:image:height',
          content: String(meta.og.imageHeight),
        }),
      );
    }
    children.push(
      createElement('meta', { key: 'twimage', name: 'twitter:image', content: meta.og.image }),
    );
  }
  meta.jsonLd.forEach((node, index) => {
    children.push(
      createElement(
        'script',
        {
          key: `ld-${index}`,
          type: 'application/ld+json',
        },
        JSON.stringify(node),
      ),
    );
  });

  // The exported locale set, so the client derives identical hreflang/canonical
  // (never referencing a page that was not exported).
  children.push(
    createElement(
      'script',
      { key: 'seo-langs', type: 'application/json', id: '__seo_langs__' },
      JSON.stringify(availableLocales()),
    ),
  );

  return createElement(Head, null, ...children);
}

/**
 * Serialize page data for hydration so a prerendered list/page can be read on
 * the client's first render (`readInitial` / `readInitialDiscovery`). The id is
 * derived from the reader's cache key — pages must never share one.
 *
 * Web-only: a raw `<script>` host element has no native view config, so
 * rendering it on iOS/Android throws "View config getter callback for component
 * `script` must be a function". It only feeds the web hydration reader (which
 * reads it via `document`), so native renders nothing.
 */
export function SeoData({ cacheKey, data }: { cacheKey: string; data: unknown }) {
  if (Platform.OS !== 'web') return null;
  return createElement(
    'script',
    { type: 'application/json', id: seoDataId(cacheKey) },
    JSON.stringify(data),
  );
}
