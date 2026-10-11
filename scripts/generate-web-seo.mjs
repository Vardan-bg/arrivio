// Post-export SEO build step for the static site.
//
// After `expo export` produces `dist/`, this:
//   1. rewrites `<html lang dir>` per locale directory (a static template can
//      not know the locale),
//   2. scans the exported HTML (the artifact is the source of truth) and writes
//      one sitemap per locale (`dist/sitemaps/<code>.xml`) with hreflang
//      alternates for paths that exist in each locale,
//   3. writes the sitemap index (`dist/sitemap.xml`) and `dist/robots.txt`.
//
// Usage: node scripts/generate-web-seo.mjs   (after `expo export --platform web`)

import { readdirSync, readFileSync, statSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const DIST = 'dist';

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

const env = { ...loadEnv('.env'), ...process.env };
const SUPABASE_URL = env.EXPO_PUBLIC_SUPABASE_URL;
const ANON = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
export const SITE = (env.EXPO_PUBLIC_SITE_URL ?? 'https://arrivio.app').replace(/\/$/, '');
export const DEFAULT_LOCALE = 'en';

// Public static routes; keep in sync with the app's public routes.
const STATIC_ROUTES = ['/', '/browse'];

// Category pages (/browse/<slug>); keep in sync with src/lib/constants/categories.ts.
const CATEGORY_SLUGS = [
  'healthcare', 'government', 'finance', 'education', 'retail', 'food', 'entertainment',
  'sports', 'hobbies', 'business', 'community', 'transport', 'customer_service', 'other',
];

// Internal routes that must never be indexed or crawled.
const INTERNAL_DISALLOW = [
  '/user',
  '/owner',
  '/operator',
  '/monitor',
  '/admin',
  '/organizations',
  '/payment',
  '/verify',
  '/invitations',
  '/create-org',
  '/account',
  '/(app)',
  '/(auth)',
];

async function rest(resource, params) {
  const query = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${resource}?${query}`, {
    headers: { apikey: ANON, authorization: `Bearer ${ANON}` },
  });
  if (!res.ok) throw new Error(`REST ${resource} -> ${res.status}`);
  return res.json();
}

export function localized(locale, path) {
  const clean = path === '/' ? '' : path;
  return `${SITE}/${locale}${clean}`;
}

export function alternates(locales, path, defaultLocale) {
  const list = locales.map((code) => ({ hreflang: code, href: localized(code, path) }));
  if (locales.includes(defaultLocale)) {
    list.push({ hreflang: 'x-default', href: localized(defaultLocale, path) });
  }
  return list;
}

function* walkHtml(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walkHtml(full);
    else if (name.endsWith('.html')) yield full;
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
  for (const file of walkHtml(distDir)) {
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
 * Per-locale sitemap entries. A URL is included only when it is both published
 * for that locale AND indexable; alternates reference the same path only in
 * locales that actually exported it.
 */
export function buildLocaleEntries(byLocale, indexablePaths, defaultLocale) {
  const locales = [...byLocale.keys()].sort();
  const entries = new Map();
  for (const locale of locales) {
    const urls = [];
    for (const path of [...byLocale.get(locale)].sort()) {
      if (!indexablePaths.has(path)) continue;
      const present = locales.filter((code) => byLocale.get(code).has(path));
      urls.push({ loc: localized(locale, path), alternates: alternates(present, path, defaultLocale) });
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
      return `  <url>\n    <loc>${u.loc}</loc>\n${alts}\n  </url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${body}\n</urlset>\n`;
}

export function sitemapIndexXml(locales, lastmod) {
  const body = locales
    .map((code) => `  <sitemap>\n    <loc>${SITE}/sitemaps/${code}.xml</loc>\n    <lastmod>${lastmod}</lastmod>\n  </sitemap>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`;
}

export function robotsTxt() {
  const disallow = INTERNAL_DISALLOW.map((p) => `Disallow: ${p}`).join('\n');
  return `User-agent: *\nAllow: /\n${disallow}\n\nSitemap: ${SITE}/sitemap.xml\n`;
}

function rewriteHtmlLang(languages) {
  const dirs = readdirSync(DIST).filter((name) => {
    const full = join(DIST, name);
    return statSync(full).isDirectory() && languages.some((l) => l.code === name);
  });
  let rewritten = 0;
  for (const [code, rtl] of languages.map((l) => [l.code, l.rtl])) {
    if (!dirs.includes(code)) continue;
    const htmlDir = join(DIST, code);
    for (const file of walkHtml(htmlDir)) {
      const html = readFileSync(file, 'utf8');
      const tag = `<html lang="${code}"${rtl ? ' dir="rtl"' : ''}>`;
      const next = html.replace(/<html[^>]*>/, tag);
      if (next !== html) {
        writeFileSync(file, next);
        rewritten++;
      }
    }
  }
  return rewritten;
}

/** Indexable public paths, from PG (static/category + flagged entities). */
async function indexablePaths() {
  const paths = new Set(STATIC_ROUTES);
  for (const slug of CATEGORY_SLUGS) paths.add(`/browse/${slug}`);

  const orgs = await rest('organizations', {
    select: 'id,is_indexable',
    status: 'eq.confirmed',
    limit: '5000',
  });
  for (const o of orgs) if (o.is_indexable) paths.add(`/org/${o.id}`);

  const queues = await rest('queues', {
    select: 'id,is_indexable',
    status: 'eq.active',
    visibility: 'eq.listed',
    organization_id: 'not.is.null',
    limit: '5000',
  });
  for (const q of queues) if (q.is_indexable) paths.add(`/queues/${q.id}`);

  const events = await rest('attendance_occurrences', {
    select: 'id,queues!inner(is_indexable)',
    status: 'eq.active',
    limit: '5000',
  });
  for (const e of events) if (e.queues?.is_indexable) paths.add(`/events/${e.id}`);

  return paths;
}

async function main() {
  if (!existsSync(DIST)) throw new Error('dist/ not found — run `expo export --platform web` first');
  if (!SUPABASE_URL || !ANON) throw new Error('Missing EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY');

  const languages = await rest('languages', {
    select: 'code,rtl',
    enabled: 'eq.true',
    order: 'sort_order.asc',
  });
  const knownLocales = new Set(languages.map((l) => l.code));

  const byLocale = scanDist(DIST, knownLocales);
  if (byLocale.size === 0) throw new Error('[seo] no exported locale directories found in dist/');

  const indexable = await indexablePaths();
  const entries = buildLocaleEntries(byLocale, indexable, DEFAULT_LOCALE);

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

  const rewritten = rewriteHtmlLang(languages);
  console.log(
    `[seo] locales: ${locales.join(', ')}; ${urlCount} urls across ${locales.length} sitemaps; ${rewritten} html files localized; robots.txt written`,
  );
}

const isDirectRun =
  process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/generate-web-seo.mjs');
if (isDirectRun) {
  main().catch((err) => {
    console.error('[seo] failed:', err);
    process.exit(1);
  });
}
