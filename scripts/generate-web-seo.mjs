import {
  organizationIndexable,
  queueIndexable,
  eventIndexable,
  eventInExportWindow,
} from '../src/lib/seo/eligibility.mjs';
// Post-export SEO build step for the static site.
//
// After `expo export` produces `dist/`, this:
//   0. refuses to run unless `EXPO_PUBLIC_SITE_URL` is a real public origin (a
//      localhost origin would publish canonicals/sitemap/robots pointing at a
//      dev server); `SEO_ALLOW_DEV_SITE_URL=1` opts out for local previews,
//   1. prunes build artifacts that are not real URLs (route-group duplicates
//      `(app)`/`(auth)` and literal `[param]` fallbacks) to keep the deploy small,
//   2. rewrites `<html lang dir>` per locale directory,
//   3. scans the exported HTML (the artifact is the source of truth) and writes
//      one sitemap per locale (`dist/sitemaps/<code>.xml`) with hreflang
//      alternates + `<lastmod>`,
//   4. writes the sitemap index (`dist/sitemap.xml`) and `dist/robots.txt`.
//
// Usage: node scripts/generate-web-seo.mjs   (after `expo export --platform web`)
//        node scripts/generate-web-seo.mjs --check   (origin guard only)

import {
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  rmSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { discoveryRobots, writeDiscoveryArtifacts } from './discovery-artifacts.mjs';
import { rebrandLocaleStrings } from './lib/rebrand-locale.mjs';
const crawlerRegistry = JSON.parse(
  readFileSync('backend/src/shared/discovery-crawlers.json', 'utf8'),
);

const DIST = 'dist';
const APP_SHELL_FILE = 'app-shell.html';

function loadEnv(file) {
  if (!existsSync(file)) return {};
  const env = {};
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    env[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return env;
}

// Match Expo/backend precedence: .env.local overrides .env. This postbuild
// talks to the same Supabase project the export just rendered from; reading
// only `.env` produced sitemap/hreflang data from a different database when a
// developer was switched to the local plane.
const env = { ...loadEnv('.env'), ...loadEnv('.env.local'), ...process.env };
const SUPABASE_URL = env.EXPO_PUBLIC_SUPABASE_URL;
const ANON = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const DEFAULT_SITE_URL = 'https://attnd.io';
export const SITE = (env.EXPO_PUBLIC_SITE_URL ?? DEFAULT_SITE_URL).replace(/\/$/, '');

/**
 * Latest valid ISO timestamp among the inputs. Used to give static routes a
 * freshness signal when translated UI resources are republished, because their
 * own `static_route_indexing.updated_at` only tracks admin route edits.
 */
export function latestIso(...values) {
  let best = null;
  let bestTs = -Infinity;
  for (const value of values) {
    if (!value) continue;
    const ts = Date.parse(value);
    if (Number.isNaN(ts) || ts <= bestTs) continue;
    bestTs = ts;
    best = new Date(ts).toISOString();
  }
  return best;
}

/** Last upload time of the public locale manifest (translation publish time). */
export async function manifestLastModified() {
  try {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/public/locales/manifest.json`, {
      method: 'HEAD',
    });
    const value = res.headers.get('last-modified');
    return value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null;
  } catch {
    return null;
  }
}
export const DEFAULT_LOCALE = 'en';

/**
 * Allowlist for the Cloudflare Pages root-language Function. It mirrors the
 * exported locale directories: the Function must never redirect `/` to a
 * language the build did not produce. Written to `dist/_i18n/root-locales.json`
 * and read through `env.ASSETS`.
 */
export function rootLocaleConfig(locales = [], defaultLocale = DEFAULT_LOCALE) {
  const unique = [...new Set([defaultLocale, ...locales])].sort();
  return { default: defaultLocale, locales: unique };
}

/**
 * The synchronous snapshot consumed by `src/i18n/index.ts` before hydration.
 * Legacy brand strings are normalized by `lib/rebrand-locale.mjs`.
 */
export function localeHydrationScript(code, data) {
  const payload = JSON.stringify({ code, data: rebrandLocaleStrings(data) })
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return `globalThis.__ATTNDIO_LOCALE__=${payload};\n`;
}

/** Loopback origins that must never end up in a deployed artifact. */
const DEV_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i;

/**
 * The origin baked into canonical/og:url/hreflang/sitemap/robots must be the
 * real public origin: an export that ships `http://localhost:8081` publishes
 * canonicals pointing at a dev server (and a sitemap Google will reject). The
 * build is refused unless `EXPO_PUBLIC_SITE_URL` is a real origin, or
 * `SEO_ALLOW_DEV_SITE_URL=1` opts out for a local preview build (mirrors
 * `SEO_ALLOW_FALLBACK` in the locale build). Returns the origin it validated.
 *
 * @param {Record<string, string | undefined>} [envMap]
 * @param {string} [site]
 * @returns {string}
 */
export function assertDeployableSiteUrl(envMap = env, site = SITE) {
  if (envMap.SEO_ALLOW_DEV_SITE_URL === '1') return site;
  const raw = (envMap.EXPO_PUBLIC_SITE_URL ?? '').trim();
  if (!raw) {
    throw new Error(
      '[seo] EXPO_PUBLIC_SITE_URL is not set: refusing to bake a guessed origin into ' +
        `canonical/og:url/hreflang/sitemap/robots. Set it to the public origin (e.g. ${DEFAULT_SITE_URL}) — ` +
        'or SEO_ALLOW_DEV_SITE_URL=1 for a local preview build.',
    );
  }
  if (DEV_ORIGIN.test(raw)) {
    throw new Error(
      `[seo] EXPO_PUBLIC_SITE_URL is "${raw}": a deployable export cannot point ` +
        'canonical/og:url/sitemap/robots at a local dev server. Set the public origin — ' +
        'or SEO_ALLOW_DEV_SITE_URL=1 for a local preview build.',
    );
  }
  return site;
}

// Internal routes that must never be indexed or crawled.
const INTERNAL_AREAS = [
  'user',
  'owner',
  'operator',
  'monitor',
  'admin',
  'organizations',
  'payment',
  'verify',
  'invitations',
  'account',
  'discoverability',
];

const INTERNAL_DISALLOW = [
  '/_sitemap',
  '/+not-found',
  '/app-shell',
  ...INTERNAL_AREAS.map((area) => `/${area}`),
];

async function restPage(resource, params) {
  const query = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${resource}?${query}`, {
    headers: { apikey: ANON, authorization: `Bearer ${ANON}` },
  });
  if (!res.ok) throw new Error(`REST ${resource} -> ${res.status}`);
  return res.json();
}

export async function rest(resource, params) {
  // PostgREST caps a response independently of the requested limit.
  if (!['organizations', 'queues', 'attendance_occurrences', 'editorial_events'].includes(resource))
    return restPage(resource, params);
  const rows = [];
  let cursor = '';
  for (;;) {
    const page = await restPage(resource, {
      ...params,
      order: 'id.asc',
      limit: '500',
      ...(cursor ? { id: `gt.${cursor}` } : {}),
    });
    if (!page.length) return rows;
    const next = page[page.length - 1].id;
    if (!next || next <= cursor) throw new Error(`REST ${resource}: pagination did not advance`);
    rows.push(...page);
    cursor = next;
  }
}

export function localized(locale, path) {
  // Locale roots are served as `/en/` (the host 308-redirects `/en`), so
  // canonical/hreflang/sitemap must name the final URL.
  const clean = path === '/' ? '/' : path;
  return `${SITE}/${locale}${clean}`;
}

export function alternates(locales, path, defaultLocale) {
  const list = locales.map((code) => ({ hreflang: code, href: localized(code, path) }));
  if (locales.includes(defaultLocale)) {
    list.push({ hreflang: 'x-default', href: localized(defaultLocale, path) });
  }
  return list;
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}

/**
 * Remove build artifacts that are not real URLs: Expo writes route-group
 * duplicates (`(app)`/`(auth)`) and literal `[param]` fallbacks for dynamic
 * routes. Both are unreachable/duplicated; the flattened paths are the real
 * pages. Returns the number of removed entries.
 */
export function pruneArtifacts(distDir) {
  let removed = 0;
  function walk(dir) {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (
        /^[^/]+\/browse\/org(?:\/|$)/.test(full.slice(distDir.length + 1).replace(/\\/g, '/')) ||
        name === '(app)' ||
        name === '(auth)' ||
        name === '_sitemap.html' ||
        /\[[^\]]+\]/.test(name)
      ) {
        rmSync(full, { recursive: true, force: true });
        removed++;
        continue;
      }
      if (statSync(full).isDirectory()) walk(full);
    }
  }
  walk(distDir);
  return removed;
}

/**
 * Build the client-only fallback shell used for routes that cannot be
 * prerendered (private dynamic routes, action pages, and entities added after
 * the export). It is cloned from the root HTML, not from a route-specific
 * export: the root is an empty `<Redirect>` document, so serving it for any
 * dynamic URL gives Expo Router a blank mount point and lets the client resolve
 * the actual URL.
 *
 * The hydration flag MUST be removed: the shell was rendered for `/`, not for
 * the requested route, so hydrating it would mismatch (React #418). A full
 * client render is correct and intentional here.
 *
 * `languages` comes from the `languages` table and gives the shell an immediate
 * `lang`/`dir` for `/es/...`, `/ar/...`, etc. before the bundle runs; the app
 * keeps those attributes in sync on later client-side locale changes.
 *
 * @param {string} html root `index.html`
 * @param {{ code: string, rtl: boolean }[]} languages
 * @param {string[]} exportedLocales actual `dist/<locale>` set
 * @returns {string}
 */
export function createAppShell(html, languages = [], exportedLocales = []) {
  if (!/<div\b[^>]*\bid=["']root["']/i.test(html)) {
    throw new Error(`[seo] cannot build ${APP_SHELL_FILE}: root HTML has no #root mount point`);
  }

  let shell = html.replace(
    /<script\b[^>]*>\s*globalThis\.__EXPO_ROUTER_HYDRATE__\s*=\s*true;?\s*<\/script>/gi,
    '',
  );
  if (/__EXPO_ROUTER_HYDRATE__\s*=\s*true/.test(shell)) {
    throw new Error(
      `[seo] cannot build ${APP_SHELL_FILE}: hydration flag has an unexpected shape; ` +
        'update createAppShell() so fallback loads do a client render',
    );
  }

  if (!/<title\b[^>]*>[\s\S]*?<\/title>/i.test(shell)) {
    throw new Error(`[seo] cannot build ${APP_SHELL_FILE}: root HTML has no <title>`);
  }
  shell = shell.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, '<title>attnd.io</title>');

  if (!/<\/head>/i.test(shell)) {
    throw new Error(`[seo] cannot build ${APP_SHELL_FILE}: root HTML has no </head>`);
  }

  // Keep the transform idempotent: `seo:postbuild` can be run again on an
  // already-normalized dist without stacking robots tags or locale scripts.
  shell = shell.replace(/<!--attndio-app-shell-->[\s\S]*?<!--\/attndio-app-shell-->/g, '');

  const localeMap = Object.fromEntries(languages.map(({ code, rtl }) => [code, Boolean(rtl)]));
  const localeBootstrap =
    '<script>(function(){try{' +
    'var code=(location.pathname.split("/")[1]||"");' +
    `var rtl=${JSON.stringify(localeMap).replace(/</g, '\\u003c')};` +
    'if(Object.prototype.hasOwnProperty.call(rtl,code)){' +
    'document.documentElement.lang=code;' +
    'document.documentElement.dir=rtl[code]?"rtl":"ltr";' +
    '}}catch(e){}})();</script>';
  // The SEO language set is the *exported* set, never the enabled DB list:
  // fallback pages must not advertise languages that have no prerendered page.
  const seoLangs = `<script type="application/json" id="__seo_langs__">${JSON.stringify(
    exportedLocales,
  ).replace(/</g, '\\u003c')}</script>`;
  const shellFlag = '<script>globalThis.__ATTNDIO_SPA_SHELL__=true;</script>';
  const head =
    '<!--attndio-app-shell--><meta name="robots" content="noindex,follow"/>' +
    seoLangs +
    shellFlag +
    localeBootstrap +
    '<!--/attndio-app-shell-->';

  return shell.replace(/<\/head>/i, `${head}</head>`);
}

/**
 * Inject the actual exported locale set into every HTML document. The client
 * reads this stable, non-Head-managed element; `SeoHead` must not render a
 * competing `__seo_langs__` tag that React Helmet could replace with an empty
 * value after hydration.
 */
export function injectSeoLangs(html, locales = []) {
  const script = `<script type="application/json" id="__seo_langs__">${JSON.stringify(
    locales,
  ).replace(/</g, '\\u003c')}</script>`;
  const existing = /<script\b[^>]*\bid=["']__seo_langs__["'][^>]*>[\s\S]*?<\/script>/i;
  return existing.test(html)
    ? html.replace(existing, script)
    : html.replace(/<\/head>/i, `${script}</head>`);
}

/**
 * Point absolute Storage URLs at the configured Supabase project.
 *
 * Entity rows store the full public URL returned by the uploader, so data copied
 * from a dev/staging project keeps that project's origin forever. A deployable
 * artifact must never carry `http://pc.tail...:54321` (or an old project ref) in
 * HTML, JSON-LD, OG tags or the inline hydration payload: rewrite only the
 * origin of `/storage/v1/object|render/...` paths, preserving the bucket path
 * and any query string. Relative storage paths are expanded too.
 */
export function normalizeStorageUrls(html, supabaseUrl = SUPABASE_URL) {
  if (!supabaseUrl) return html;
  const base = supabaseUrl.replace(/\/$/, '');
  return html
    .replace(
      /(?:https?:)?\/\/[^\s"'<>\\/]+(\/storage\/v1\/(?:object|render)\/)/g,
      (_match, path) => `${base}${path}`,
    )
    .replace(
      /(["'(=])(\/storage\/v1\/(?:object|render)\/)/g,
      (_match, prefix, path) => `${prefix}${base}${path}`,
    );
}

/** Normalize a single stored image URL (sitemap image entries). */
export function normalizeStorageUrl(url, supabaseUrl = SUPABASE_URL) {
  if (!url || !supabaseUrl) return url;
  return normalizeStorageUrls(url, supabaseUrl);
}

/** Inject the build-time static-route robots map into every HTML document. */
export function injectStaticIndexing(html, indexing = {}) {
  if (Object.keys(indexing).length === 0) return html;
  const script = `<script type="application/json" id="__seo_static_index__">${JSON.stringify(
    indexing,
  ).replace(/</g, '\\u003c')}</script>`;
  const existing = /<script\b[^>]*\bid=["']__seo_static_index__["'][^>]*>[\s\S]*?<\/script>/i;
  return existing.test(html)
    ? html.replace(existing, script)
    : html.replace(/<\/head>/i, `${script}</head>`);
}

/**
 * Fail the build if a sitemap entry points at a URL that was not actually
 * exported (the symptom of an env/data-plane mismatch or a stale catalog).
 */
function hasExportedTarget(distDir, loc) {
  const pathname = new URL(loc).pathname;
  const [locale, ...rest] = pathname.replace(/^\/+/, '').split('/');
  const relative = rest.join('/');
  const candidates = relative
    ? [join(distDir, locale, `${relative}.html`), join(distDir, locale, relative, 'index.html')]
    : [join(distDir, locale, 'index.html'), join(distDir, `${locale}.html`)];
  return candidates.some((file) => existsSync(file));
}

export function assertSitemapTargets(distDir, entries) {
  for (const urls of entries.values()) {
    for (const url of urls) {
      if (!hasExportedTarget(distDir, url.loc)) {
        throw new Error(`[seo] sitemap URL has no exported target: ${url.loc}`);
      }
      // hreflang must never advertise a locale page that was not exported.
      for (const alternate of url.alternates ?? []) {
        if (!hasExportedTarget(distDir, alternate.href)) {
          throw new Error(
            `[seo] hreflang target has no exported page: ${alternate.href} (from ${url.loc})`,
          );
        }
      }
    }
  }
}

/**
 * Published URL set from the exported artifact: `Map<locale, Set<path>>`.
 * `dist/en.html` and `dist/en/index.html` both map to locale `en`, path `/`.
 * Only directories whose name is a known language code are considered.
 */
export function scanDist(distDir, knownLocales) {
  const byLocale = new Map();
  if (!existsSync(distDir)) return byLocale;
  for (const file of walk(distDir)) {
    if (!file.endsWith('.html')) continue;
    const rel = file.slice(distDir.length + 1).replace(/\\/g, '/');
    let path = rel.slice(0, -'.html'.length);
    if (path.endsWith('/index')) path = path.slice(0, -'/index'.length);
    const [locale, ...rest] = path.split('/');
    if (!knownLocales.has(locale)) continue;
    const routePath = rest.length ? `/${rest.join('/')}` : '/';
    if (!byLocale.has(locale)) byLocale.set(locale, new Set());
    byLocale.get(locale).add(routePath);
  }
  return byLocale;
}

/**
 * Per-locale sitemap entries. `indexable` maps a path to `{ lastmod, images }`;
 * a URL is included only when it is both published for that locale AND
 * indexable, with alternates for the same path in locales that actually
 * exported it.
 */
/**
 * Pages that exist only in English (legal notices are excluded from machine
 * translation). Only the default-locale URL is listed and canonical; translated
 * locale paths for these documents are not advertised as alternates.
 */
export const ENGLISH_ONLY_PATHS = new Set([
  '/legal/',
  '/legal',
  '/legal/privacy',
  '/legal/terms',
  '/legal/cookies',
  '/legal/registration',
  '/legal/subscriptions',
  '/legal/account-deletion',
]);

export function buildLocaleEntries(byLocale, indexable, defaultLocale) {
  const locales = [...byLocale.keys()].sort();
  const entries = new Map();
  for (const locale of locales) {
    const urls = [];
    for (const path of [...byLocale.get(locale)].sort()) {
      // Marketing routes with a trailing slash (e.g. `/best/`) are exported as
      // `<locale>/best/index.html`, so the dist scan yields `/best` while the
      // indexable catalog uses `/best/`. Resolve to the catalog key so the hub
      // is listed with its canonical trailing-slash URL instead of being
      // dropped from the sitemap.
      // Directory-index routes are exported as `<route>/index.html`, so the
      // dist scan yields `/legal` while the canonical URL is `/legal/`. Prefer
      // the trailing-slash catalog key whenever it exists (same rule as the
      // `/best/` hub) so the sitemap lists the final URL, not the 308 source.
      const indexablePath = indexable.has(`${path}/`)
        ? `${path}/`
        : indexable.has(path)
          ? path
          : null;
      if (!indexablePath || /^\/browse\/org(?:\/|$)/.test(path)) continue;
      const englishOnly = ENGLISH_ONLY_PATHS.has(indexablePath);
      if (englishOnly && locale !== defaultLocale) continue;
      const meta = indexable.get(indexablePath) ?? {};
      const present = locales.filter((code) => byLocale.get(code).has(path));
      urls.push({
        loc: localized(locale, indexablePath),
        lastmod: meta.lastmod ?? undefined,
        images: meta.images ?? [],
        alternates: englishOnly ? [] : alternates(present, indexablePath, defaultLocale),
      });
    }
    entries.set(locale, urls);
  }
  return entries;
}

export function sitemapXml(urls) {
  const body = urls
    .map((u) => {
      const alts = u.alternates
        .map((a) => `    <xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${a.href}"/>`)
        .join('\n');
      const lastmod = u.lastmod
        ? `\n    <lastmod>${new Date(u.lastmod).toISOString()}</lastmod>`
        : '';
      const images = (u.images ?? [])
        .map((src) => `    <image:image>\n      <image:loc>${src}</image:loc>\n    </image:image>`)
        .join('\n');
      return `  <url>\n    <loc>${u.loc}</loc>${lastmod}\n${alts}${images ? `\n${images}` : ''}\n  </url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${body}\n</urlset>\n`;
}

export function sitemapIndexXml(locales, lastmod) {
  const body = locales
    .map(
      (code) =>
        `  <sitemap>\n    <loc>${SITE}/sitemaps/${code}.xml</loc>\n    <lastmod>${lastmod}</lastmod>\n  </sitemap>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`;
}

export function robotsTxt() {
  // robots.txt supports `*`, so one rule per area covers every locale. The old
  // per-locale expansion produced a ~178 KB file (13 crawler groups × 42
  // locales) for no extra coverage.
  const localizedAreas = INTERNAL_AREAS.map((area) => `/*/${area}`);
  const localizedActions = ['/*/queues/*/operator', '/*/operations-preview', '/*?redirect='];
  const disallow = [...INTERNAL_DISALLOW, ...localizedAreas, ...localizedActions]
    .map((p) => `Disallow: ${p}`);
  const rules = [
    ...disallow,
    // `/*/owner` also matches the public `/features/owner` route. A more
    // specific Allow wins under the robots longest-match rule.
    'Allow: /*/features/owner',
    'Allow: /*/features/consumer',
  ].join('\n');
  return `User-agent: *\nAllow: /\n${rules}\n\n${discoveryRobots(crawlerRegistry, rules, env.DISCOVERY_TRAINING_POLICY ?? 'inherit')}\nSitemap: ${SITE}/sitemap.xml\n`;
}

function webOrigin(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * Security headers for the static site, written to `dist/_headers` (Cloudflare
 * Pages and Netlify read it; Vercel needs the same values in `vercel.json`).
 *
 * The CSP keeps the Expo runtime working (inline theme/SEO scripts and
 * runtime-injected styles) while restricting every network origin to the API,
 * Supabase, the map style/tiles, Cloudflare analytics, Sentry and optional Crisp chat.
 * Cover images may be external, so images allow HTTPS broadly; scripts do not.
 */
/** @param {Record<string, string | undefined>} [source] */
export function webSecurityHeaders(source = env) {
  // An http origin is only possible for a local preview build (the production
  // build refuses non-HTTPS origins); its CSP still has to allow the same API
  // and Supabase hosts over http/ws or the preview is broken by the header.
  const origins = [
    webOrigin(source.EXPO_PUBLIC_API_URL),
    webOrigin(source.EXPO_PUBLIC_SUPABASE_URL),
  ].filter(Boolean);
  // Only the deployable (HTTPS) build upgrades insecure requests. A local
  // preview served over HTTP must keep calling its http/ws API and Supabase.
  const siteOrigin = webOrigin(source.EXPO_PUBLIC_SITE_URL);
  const secureSite = !siteOrigin || siteOrigin.startsWith('https://');
  const sentryOrigin = webOrigin(source.EXPO_PUBLIC_SENTRY_DSN);
  const connect = [
    ...new Set([
      "'self'",
      ...origins,
      ...origins.map((origin) => origin.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:')),
      'https://basemaps.cartocdn.com',
      'https://*.basemaps.cartocdn.com',
      'https://client.crisp.chat',
      'wss://client.crisp.chat',
      'https://client.relay.crisp.chat',
      'wss://client.relay.crisp.chat',
      // Cloudflare may inject its analytics beacon at the edge.
      'https://cloudflareinsights.com',
      // Google Analytics 4 (gtag.js + collection endpoints). The tag itself is
      // loaded only after the visitor allows analytics in Cookie settings.
      'https://www.googletagmanager.com',
      'https://www.google-analytics.com',
      'https://*.google-analytics.com',
      'https://analytics.google.com',
      'https://*.analytics.google.com',
      // Regional and self-hosted Sentry DSNs need their configured origin.
      ...(sentryOrigin ? [sentryOrigin] : []),
      'https://*.ingest.sentry.io',
    ]),
  ];
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline' https://client.crisp.chat https://static.cloudflareinsights.com https://www.googletagmanager.com",
    "style-src 'self' 'unsafe-inline' https://client.crisp.chat",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://client.crisp.chat",
    `connect-src ${connect.join(' ')}`,
    "worker-src 'self' blob:",
    "frame-src https://game.crisp.chat",
    "media-src 'self' blob: https:",
    "manifest-src 'self'",
    ...(secureSite ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
  return [
    ['Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload'],
    ['X-Content-Type-Options', 'nosniff'],
    ['X-Frame-Options', 'DENY'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    // The app needs camera (QR scanning) and geolocation (region confirmation)
    // on its own origin; the API response policy can stay fully restrictive.
    ['Permissions-Policy', 'camera=(self), microphone=(), geolocation=(self), payment=()'],
    ['Cross-Origin-Opener-Policy', 'same-origin'],
    ['Content-Security-Policy', csp],
  ];
}

/**
 * Render the Cloudflare Pages / Netlify `_headers` file for the whole site.
 *
 * `extraRules` preserves path-specific rules from `public/_headers` (AASA and
 * assetlinks Content-Type), which Expo copies into `dist/`; replacing the file
 * with only the `/*` block would silently drop them. Reading the committed
 * source instead of `dist/` keeps regeneration idempotent.
 */
export function headersFile(headers, extraRules = '') {
  const base = `/*\n${headers.map(([name, value]) => `  ${name}: ${value}`).join('\n')}\n`;
  const rest = extraRules.trim();
  return rest ? `${base}\n${rest}\n` : base;
}

/**
 * Write one small JS snapshot per exported non-default locale. Each prerendered
 * HTML loads its own file before the app bundle, so the first client render uses
 * the same strings as the server HTML instead of the English bundle fallback.
 * The file name is content-hashed so a deploy can never be paired with a stale
 * cached snapshot. A missing manifest/resource only skips that locale (the export
 * itself would already have failed without its UI strings).
 *
 * @returns {Map<string, string>} locale code -> file name
 */
async function writeLocaleHydrationScripts(locales) {
  const written = new Map();
  if (!SUPABASE_URL) return written;
  const base = `${SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/public/locales`;
  const read = async (url) => {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
  let manifest;
  try {
    manifest = await read(`${base}/manifest.json`);
  } catch (err) {
    console.warn(`[seo] locale hydration bundles skipped: ${err.message}`);
    return written;
  }
  const targets = locales
    .filter((code) => code !== DEFAULT_LOCALE)
    .map((code) => ({ code, file: manifest?.languages?.[code]?.file }))
    .filter((entry) => typeof entry.file === 'string' && entry.file);
  const snapshots = await Promise.all(
    targets.map(async ({ code, file }) => {
      try {
        const data = await read(`${base}/${file}`);
        return { code, data };
      } catch (err) {
        console.warn(`[seo] locale hydration bundle for ${code} skipped: ${err.message}`);
        return null;
      }
    }),
  );
  mkdirSync(join(DIST, '_i18n'), { recursive: true });
  for (const snapshot of snapshots) {
    if (!snapshot) continue;
    const script = localeHydrationScript(snapshot.code, snapshot.data);
    const version = createHash('sha256').update(script).digest('hex').slice(0, 16);
    const name = `${snapshot.code}.${version}.js`;
    writeFileSync(join(DIST, '_i18n', name), script);
    written.set(snapshot.code, name);
  }
  return written;
}

function rewriteHtmlLang(languages, hydrationFiles = new Map()) {
  const dirs = readdirSync(DIST).filter((name) => {
    const full = join(DIST, name);
    return statSync(full).isDirectory() && languages.some((l) => l.code === name);
  });
  let rewritten = 0;
  for (const [code, rtl] of languages.map((l) => [l.code, l.rtl])) {
    if (!dirs.includes(code)) continue;
    const htmlDir = join(DIST, code);
    const hydrationName = hydrationFiles.get(code);
    const hydrationTag = hydrationName ? `/_i18n/${hydrationName}` : null;
    for (const file of walk(htmlDir)) {
      if (!file.endsWith('.html')) continue;
      const html = readFileSync(file, 'utf8');
      const tag = `<html lang="${code}"${rtl ? ' dir="rtl"' : ''}>`;
      let next = html.replace(/<html[^>]*>/, tag);
      // Deferred scripts run in document order, so this snapshot is ready before
      // the Expo entry bundle starts hydrating the translated markup.
      if (hydrationTag && !next.includes(hydrationTag)) {
        next = next.replace('</head>', `<script defer src="${hydrationTag}"></script></head>`);
      }
      if (next !== html) {
        writeFileSync(file, next);
        rewritten++;
      }
    }
  }
  return rewritten;
}

/**
 * Indexable public paths → `{ lastmod, images }`. Static/category routes come
 * from `static_route_indexing` (so the admin toggles work); entities carry their
 * `updated_at` and cover/logo image.
 */
/**
 * @param {(resource: string, params?: Record<string, string>) => Promise<any[]>} [read]
 * @param {string | null} [freshness]
 */
export async function indexableMeta(read = rest, freshness = null) {
  const meta = new Map();

  // Marketing routes are shipped by code; include them until the admin panel
  // has a row for them, but never override an explicit is_indexable=false.
  const DEFAULT_MARKETING_ROUTES = [
    '/queue-management',
    '/appointment-booking',
    '/event-registration',
    '/pricing',
    '/solutions',
    '/solutions/healthcare',
    '/solutions/beauty',
    '/solutions/restaurants',
    '/solutions/retail',
    '/solutions/government',
    '/about',
    '/help',
    '/download',
    '/legal/',
    '/best/',
    '/best/queue-management-2027',
    '/best/appointment-booking-2027',
    '/best/event-registration-2027',
    '/best/waitwhile-alternatives-2027',
    '/best/qminder-alternatives-2027',
  ];
  const routes = await read('static_route_indexing', {
    select: 'route_id,is_indexable,updated_at',
    limit: '1000',
  });
  const byPath = new Map(
    routes.map((r) => [r.route_id.replace(/^static:/, ''), r]),
  );
  for (const path of DEFAULT_MARKETING_ROUTES) {
    if (!byPath.has(path)) byPath.set(path, { is_indexable: true, updated_at: undefined });
  }
  for (const [path, r] of byPath) {
    if (!r.is_indexable || /^\/browse\/org(?:\/|$)/.test(path)) continue;
    // The news hub is not a normal static route: its page hides itself while
    // the feed is empty, so a true admin row must not bypass the feed check.
    if (path === '/news/' || path === '/news') continue;
    // A locale republish changes every translated static page even though the
    // admin row itself was not edited; without this, sitemap lastmod stayed at
    // the original route date and Google had no freshness signal.
    meta.set(path, { lastmod: latestIso(r.updated_at, freshness), images: [] });
  }

  const orgs = await read('organizations', {
    select: 'id,status,is_indexable,updated_at,logo_svg',
    status: 'eq.confirmed',
    is_indexable: 'eq.true',
    limit: '5000',
  });
  for (const o of orgs) {
    if (!organizationIndexable(o)) continue;
    meta.set(`/org/${o.id}`, {
      lastmod: o.updated_at,
      images: o.logo_svg ? [normalizeStorageUrl(o.logo_svg)] : [],
    });
  }

  // Filters reduce the payload; shared predicates also validate parent policy.
  // Do not rely on RLS to enforce indexing: readable direct links may be unlisted.
  const queues = await read('queues', {
    select:
      'id,mode,status,visibility,is_indexable,updated_at,cover_image_url,organizations(status,is_indexable)',
    status: 'eq.active',
    visibility: 'eq.listed',
    mode: 'in.(booking,queue)',
    organization_id: 'not.is.null',
    is_indexable: 'eq.true',
    limit: '5000',
  });
  for (const q of queues) {
    if (!queueIndexable(q)) continue;
    meta.set(`/queues/${q.id}`, {
      lastmod: q.updated_at,
      images: q.cover_image_url ? [normalizeStorageUrl(q.cover_image_url)] : [],
    });
  }

  const events = await read('attendance_occurrences', {
    select:
      'id,status,starts_at,ends_at,cancelled_at,updated_at,queues!inner(mode,status,visibility,is_indexable,cover_image_url,organizations(status,is_indexable))',
    status: 'in.(active,closed,cancelled)',
    'queues.is_indexable': 'eq.true',
    'queues.mode': 'eq.attendance',
    limit: '5000',
  });
  for (const e of events) {
    if (!eventIndexable(e) || (e.starts_at && !eventInExportWindow(e))) continue;
    meta.set(`/events/${e.id}`, {
      lastmod: e.updated_at,
      images: e.queues?.cover_image_url ? [normalizeStorageUrl(e.queues.cover_image_url)] : [],
    });
  }

  const editorial = await read('editorial_events', {
    select: 'id,status,updated_at,is_indexable,facts',
    status: 'eq.published',
    is_indexable: 'eq.true',
    limit: '10000',
  });
  // The /news hub is listed only while its feed shows at least one upcoming
  // published event. The page's SSG branch uses the same `facts.start >= today`
  // cutoff, so a hub with only past articles renders a noindex empty state and
  // must not stay in the sitemap. The static:/news/ admin row remains the
  // explicit opt-out.
  const today = new Date().toISOString().slice(0, 10);
  const upcomingEditorial = editorial.filter(
    (row) => typeof row.facts?.start === 'string' && row.facts.start.slice(0, 10) >= today,
  );
  const newsStatic = byPath.get('/news/') ?? byPath.get('/news');
  if (upcomingEditorial.length > 0 && (!newsStatic || newsStatic.is_indexable !== false)) {
    meta.set('/news/', {
      lastmod: upcomingEditorial.reduce(
        (latest, row) => (row.updated_at > latest ? row.updated_at : latest),
        '2026-01-01T00:00:00Z',
      ),
      images: [],
    });
  }
  for (const row of editorial) meta.set(`/news/${row.id}`, { lastmod: row.updated_at, images: [] });
  return meta;
}

async function main() {
  assertDeployableSiteUrl();
  if (!existsSync(DIST))
    throw new Error('dist/ not found — run `expo export --platform web` first');
  if (!SUPABASE_URL || !ANON)
    throw new Error('Missing EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY');

  const pruned = pruneArtifacts(DIST);

  const languages = await rest('languages', {
    select: 'code,rtl',
    enabled: 'eq.true',
    order: 'sort_order.asc',
  });
  const knownLocales = new Set(languages.map((l) => l.code));

  const byLocale = scanDist(DIST, knownLocales);
  if (byLocale.size === 0) throw new Error('[seo] no exported locale directories found in dist/');

  // Actual exported directories are the source of truth for SEO alternates.
  // `enabled`/published language metadata is for `lang`/`dir` bootstrap only.
  const buildLocales = [...byLocale.keys()].sort();

  // Cloudflare Pages Function at `/` negotiates the landing language from this
  // exported set; anything outside it falls back to the default locale.
  mkdirSync(join(DIST, '_i18n'), { recursive: true });
  writeFileSync(
    join(DIST, '_i18n', 'root-locales.json'),
    `${JSON.stringify(rootLocaleConfig(buildLocales))}\n`,
  );
  const hydrationBundles = await writeLocaleHydrationScripts(buildLocales);
  const rootIndex = join(DIST, 'index.html');
  const shell = createAppShell(readFileSync(rootIndex, 'utf8'), languages, buildLocales);
  writeFileSync(join(DIST, APP_SHELL_FILE), shell);
  // Also normalize the root entry. Hosts with default SPA behavior (e.g.
  // Cloudflare Pages with no 404.html) serve it for unknown paths; without this
  // rewrite those fallback loads would hydrate the wrong tree (React #418).
  writeFileSync(rootIndex, shell);

  const staticIndexRows = await rest('static_route_indexing', {
    select: 'route_id,is_indexable',
    limit: '1000',
  });
  const staticIndexing = Object.fromEntries(
    staticIndexRows.map((row) => [row.route_id.replace(/^static:/, ''), row.is_indexable]),
  );
  for (const file of walk(DIST)) {
    if (!file.endsWith('.html')) continue;
    const html = readFileSync(file, 'utf8');
    const next = normalizeStorageUrls(
      injectStaticIndexing(injectSeoLangs(html, buildLocales), staticIndexing),
    );
    if (next !== html) writeFileSync(file, next);
  }

  const freshness = await manifestLastModified();
  const indexable = await indexableMeta(rest, freshness);
  const entries = buildLocaleEntries(byLocale, indexable, DEFAULT_LOCALE);
  assertSitemapTargets(DIST, entries);

  const sitemapDir = join(DIST, 'sitemaps');
  mkdirSync(sitemapDir, { recursive: true });

  const locales = [...entries.keys()].sort();
  let urlCount = 0;
  for (const locale of locales) {
    const urls = entries.get(locale);
    urlCount += urls.length;
    writeFileSync(join(sitemapDir, `${locale}.xml`), sitemapXml(urls));
  }
  writeFileSync(join(DIST, 'sitemap.xml'), sitemapIndexXml(locales, new Date().toISOString()));
  writeFileSync(join(DIST, 'robots.txt'), robotsTxt());
  const publicHeadersFile = join('public', '_headers');
  const extraHeaders = existsSync(publicHeadersFile)
    ? readFileSync(publicHeadersFile, 'utf8')
    : '';
  writeFileSync(
    join(DIST, '_headers'),
    headersFile(webSecurityHeaders(env), extraHeaders),
  );

  const rewritten = rewriteHtmlLang(languages, hydrationBundles);
  writeDiscoveryArtifacts(DIST, entries, SITE, {
    publicationId: env.DISCOVERY_PUBLICATION_ID,
    indexNowKey: env.INDEXNOW_KEY,
  });
  console.log(
    `[seo] pruned ${pruned} artifacts; ${APP_SHELL_FILE} written; locales: ${locales.join(', ')}; ${urlCount} urls across ${locales.length} sitemaps; ${rewritten} html files localized; ${hydrationBundles.size} locale hydration bundles; robots.txt and _headers written`,
  );
}

const isDirectRun =
  process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/generate-web-seo.mjs');
if (isDirectRun) {
  // `--check` runs only the origin guard, so `build:web` fails before spending
  // a full `expo export` on an export that could never be deployed.
  const run = process.argv.includes('--check')
    ? async () => {
        console.log(`[seo] site url ok: ${assertDeployableSiteUrl()}`);
      }
    : main;
  run().catch((err) => {
    console.error('[seo] failed:', err);
    process.exit(1);
  });
}
