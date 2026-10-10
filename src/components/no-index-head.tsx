import { createElement } from 'react';
import Head from 'expo-router/head';

/**
 * Emit `robots: noindex,follow` for internal routes (app, auth, operator,
 * monitor, attendance duplicate). Keeps them out of search results without
 * blocking crawlers. Public SEO pages use `<SeoHead>` instead.
 */
export function NoIndexHead() {
  return createElement(Head, null, createElement('meta', { name: 'robots', content: 'noindex,follow' }));
}
