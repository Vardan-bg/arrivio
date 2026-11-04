import { createElement, type ReactNode } from 'react';
import { Platform } from 'react-native';
import Head from 'expo-router/head';

import { seoDataId } from '@/lib/seo/data-id';
import type { SeoMeta } from '@/lib/seo/types';
export function serializePublicJson(data: unknown): string {
  return (JSON.stringify(data) ?? 'null')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

/**
 * Render a generated `SeoMeta` into the document head. Static export embeds it
 * in the delivered HTML; on native the head is a no-op. Uses `createElement`
 * with string tags so DOM elements type-check in an RN project.
 */
function isSpaShell(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(
    (globalThis as typeof globalThis & { __ATTNDIO_SPA_SHELL__?: boolean }).__ATTNDIO_SPA_SHELL__,
  );
}

export function SeoHead({ meta }: { meta: SeoMeta }) {
  const inShell = isSpaShell();
  const existingRobots =
    typeof document !== 'undefined' && document.querySelector('meta[name="robots"]');
  const children: ReactNode[] = [
    createElement('title', { key: 'title' }, meta.title),
    createElement('meta', { key: 'desc', name: 'description', content: meta.description ?? '' }),
    createElement('link', { key: 'llms', rel: 'describedby', type: 'text/plain', href: '/llms.txt' }),
  ];
  // The shell already carries a static noindex meta. Do not stack an
  // index,follow directive on top of it when a fallback route renders.
  if (!inShell || !existingRobots) {
    children.push(
      createElement('meta', {
        key: 'robots',
        name: 'robots',
        content: inShell ? 'noindex,follow' : meta.robots,
      }),
    );
  }
  children.push(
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
  );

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
        serializePublicJson(node),
      ),
    );
  });

  // `__seo_langs__` and `__seo_static_index__` are injected by the post-export
  // SEO step into every document, outside React Head. Rendering them here would
  // let Helmet replace a stable server value with an empty client fallback.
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
    serializePublicJson(data),
  );
}
