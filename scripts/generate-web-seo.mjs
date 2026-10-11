// Post-export SEO build step for the static site.
//
// After `expo export` produces `dist/`, this:
//   1. rewrites `<html lang dir>` per locale directory (a static template can
//      not know the locale),
//   2. writes `dist/sitemap.xml` from indexable public pages and their
//      existing locales,
//   3. writes `dist/robots.txt` (allows public, disallows internal routes).
//
// Usage: node scripts/generate-web-seo.mjs   (after `expo export --platform web`)

import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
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

// Public static routes; keep in sync with src/lib/seo/public-routes.ts.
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

export function translationLocales(defaultLocale, translations) {
  const set = new Set([defaultLocale]);
  for (const t of translations) if (t.name || t.description) set.add(t.locale);
  return [...set];
}

async function buildEntries(languages) {
  const codes = languages.map((l) => l.code);
  const entries = [];

  for (const path of STATIC_ROUTES) {
    for (const code of codes) {
      entries.push({ loc: localized(code, path), alternates: alternates(codes, path, DEFAULT_LOCALE) });
    }
  }

  for (const slug of CATEGORY_SLUGS) {
    const path = `/browse/${slug}`;
    for (const code of codes) {
      entries.push({ loc: localized(code, path), alternates: alternates(codes, path, DEFAULT_LOCALE) });
    }
  }

  const orgs = await rest('organizations', {
    select: 'id,updated_at,is_indexable,default_locale,organization_translations(locale,name,description)',
    status: 'eq.confirmed',
    limit: '5000',
  });
  for (const o of orgs) {
    if (!o.is_indexable) continue;
    const path = `/org/${o.id}`;
    const locales = translationLocales(o.default_locale, o.organization_translations ?? []);
    for (const code of locales) {
      entries.push({ loc: localized(code, path), lastmod: o.updated_at, alternates: alternates(locales, path, o.default_locale) });
    }
  }

  const queues = await rest('queues', {
    select: 'id,updated_at,is_indexable,default_locale,queue_translations(locale,name,description)',
    status: 'eq.active',
    visibility: 'eq.listed',
    organization_id: 'not.is.null',
    limit: '5000',
  });
  for (const q of queues) {
    if (!q.is_indexable) continue;
    const path = `/queues/${q.id}`;
    const locales = translationLocales(q.default_locale, q.queue_translations ?? []);
    for (const code of locales) {
      entries.push({ loc: localized(code, path), lastmod: q.updated_at, alternates: alternates(locales, path, q.default_locale) });
    }
  }

  const events = await rest('attendance_occurrences', {
    select: 'id,updated_at,status,queues!inner(default_locale,is_indexable,queue_translations(locale,name,description))',
    status: 'eq.active',
    limit: '5000',
  });
  for (const e of events) {
    const q = e.queues;
    if (!q || !q.is_indexable) continue;
    const path = `/events/${e.id}`;
    const locales = translationLocales(q.default_locale, q.queue_translations ?? []);
    for (const code of locales) {
      entries.push({ loc: localized(code, path), lastmod: e.updated_at, alternates: alternates(locales, path, q.default_locale) });
    }
  }

  return entries;
}

export function sitemapXml(entries) {
  const urls = entries
    .map((e) => {
      const alts = e.alternates
        .map((a) => `    <xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${a.href}"/>`)
        .join('\n');
      const lastmod = e.lastmod ? `\n    <lastmod>${new Date(e.lastmod).toISOString()}</lastmod>` : '';
      return `  <url>\n    <loc>${e.loc}</loc>${lastmod}\n${alts}\n  </url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`;
}

function writeSitemap(entries) {
  writeFileSync(join(DIST, 'sitemap.xml'), sitemapXml(entries));
  return entries.length;
}

export function robotsTxt() {
  const disallow = INTERNAL_DISALLOW.map((p) => `Disallow: ${p}`).join('\n');
  return `User-agent: *\nAllow: /\n${disallow}\n\nSitemap: ${SITE}/sitemap.xml\n`;
}

function writeRobots() {
  writeFileSync(join(DIST, 'robots.txt'), robotsTxt());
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
    for (const file of walk(htmlDir)) {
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

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (name.endsWith('.html')) yield full;
  }
}

async function main() {
  if (!existsSync(DIST)) throw new Error('dist/ not found — run `expo export --platform web` first');
  if (!SUPABASE_URL || !ANON) throw new Error('Missing EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY');

  const languages = await rest('languages', {
    select: 'code,rtl',
    enabled: 'eq.true',
    order: 'sort_order.asc',
  });

  const entries = await buildEntries(languages);
  const count = writeSitemap(entries);
  writeRobots();
  const rewritten = rewriteHtmlLang(languages);
  console.log(`[seo] sitemap: ${count} urls; ${rewritten} html files localized; robots.txt written`);
}

// Only run when invoked directly (importable for unit tests).
const isDirectRun =
  process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/generate-web-seo.mjs');
if (isDirectRun) {
  main().catch((err) => {
    console.error('[seo] failed:', err);
    process.exit(1);
  });
}
