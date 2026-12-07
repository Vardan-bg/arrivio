/**
 * Cloudflare Pages Function for `/`: language negotiation for the bare domain.
 *
 * Hosts without Functions get `/` from `public/_redirects` (`/ /en/ 301`), which
 * keeps the noindex app shell off the crawlable root. On Cloudflare Pages this
 * function takes over that one path (Pages Functions are not subject to
 * `_redirects`) and returns a per-visitor 302:
 *
 *   saved choice cookie -> Accept-Language -> exported default
 *
 * It is deliberately a 302 (temporary, per visitor), not a 301: the canonical,
 * indexable documents remain `/<locale>/...` with their own hreflang/x-default.
 * Crawlers normally send no Accept-Language, so they land on the default locale.
 * `no-store` prevents one visitor's redirect from being cached for everyone.
 */
import {
  chooseRootLocale,
  readLocaleCookie,
  ROOT_LOCALE_COOKIE,
  ROOT_LOCALE_FALLBACK,
  type RootLocaleConfig,
} from './lib/root-locale';

const ROOT_LOCALES_ASSET = '/_i18n/root-locales.json';

type AssetFetcher = {
  fetch(input: Request | string | URL): Promise<Response>;
};

export type PagesContext = {
  request: Request;
  env: { ASSETS?: AssetFetcher };
  next: () => Promise<Response>;
};

/** Per-isolate cache: the exported locale set changes only between deploys. */
let configPromise: Promise<RootLocaleConfig> | null = null;

async function loadConfig(context: PagesContext): Promise<RootLocaleConfig> {
  const assets = context.env?.ASSETS;
  if (!assets) return ROOT_LOCALE_FALLBACK;
  if (!configPromise) {
    configPromise = (async () => {
      try {
        const response = await assets.fetch(new URL(ROOT_LOCALES_ASSET, context.request.url));
        if (!response.ok) return ROOT_LOCALE_FALLBACK;
        const data = (await response.json()) as { default?: unknown; locales?: unknown };
        const locales = Array.isArray(data.locales)
          ? data.locales.filter(
              (code): code is string => typeof code === 'string' && code.trim().length > 0,
            )
          : [];
        const defaultLocale =
          typeof data.default === 'string' && data.default.trim()
            ? data.default.trim()
            : ROOT_LOCALE_FALLBACK.defaultLocale;
        if (!locales.length) return ROOT_LOCALE_FALLBACK;
        return { defaultLocale, locales };
      } catch {
        return ROOT_LOCALE_FALLBACK;
      }
    })();
  }
  return configPromise;
}

/** Test seam: forget the per-isolate locale set. */
export function resetRootLocaleCache(): void {
  configPromise = null;
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, next } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') return next();
  const url = new URL(request.url);
  if (url.pathname !== '/') return next();

  const config = await loadConfig(context);
  const locale = chooseRootLocale({
    cookie: readLocaleCookie(request.headers.get('cookie'), ROOT_LOCALE_COOKIE),
    acceptLanguage: request.headers.get('accept-language'),
    config,
  });
  return new Response(null, {
    status: 302,
    headers: {
      location: `/${encodeURIComponent(locale)}/${url.search}`,
      'cache-control': 'no-store',
      vary: 'Accept-Language, Cookie',
    },
  });
}
