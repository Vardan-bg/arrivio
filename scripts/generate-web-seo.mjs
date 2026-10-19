import { organizationIndexable, queueIndexable, eventIndexable } from '../src/lib/seo/eligibility.mjs';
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
const DEFAULT_SITE_URL = 'https://arrivio.app';
export const SITE = (env.EXPO_PUBLIC_SITE_URL ?? DEFAULT_SITE_URL).replace(/\/$/, '');
export const DEFAULT_LOCALE = 'en';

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
      if (name === '(app)' || name === '(auth)' || /\[[^\]]+\]/.test(name)) {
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
export function buildLocaleEntries(byLocale, indexable, defaultLocale) {
  const locales = [...byLocale.keys()].sort();
  const entries = new Map();
  for (const locale of locales) {
    const urls = [];
    for (const path of [...byLocale.get(locale)].sort()) {
      if (!indexable.has(path)) continue;
      const meta = indexable.get(path) ?? {};
      const present = locales.filter((code) => byLocale.get(code).has(path));
      urls.push({
        loc: localized(locale, path),
        lastmod: meta.lastmod ?? undefined,
        images: meta.images ?? [],
        alternates: alternates(present, path, defaultLocale),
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
      const lastmod = u.lastmod ? `\n    <lastmod>${new Date(u.lastmod).toISOString()}</lastmod>` : '';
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
    for (const file of walk(htmlDir)) {
      if (!file.endsWith('.html')) continue;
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

/**
 * Indexable public paths → `{ lastmod, images }`. Static/category routes come
 * from `static_route_indexing` (so the admin toggles work); entities carry their
 * `updated_at` and cover/logo image.
 */
export async function indexableMeta(read = rest) {
  const meta = new Map();

  const routes = await read('static_route_indexing', {
    select: 'route_id,is_indexable,updated_at',
    is_indexable: 'eq.true',
  });
  for (const r of routes) {
    meta.set(r.route_id.replace(/^static:/, ''), { lastmod: r.updated_at, images: [] });
  }

  const orgs = await read('organizations', {
    select: 'id,status,is_indexable,updated_at,logo_svg',
    status: 'eq.confirmed',
    is_indexable: 'eq.true',
    limit: '5000',
  });
  for (const o of orgs) {
    if (!organizationIndexable(o)) continue;
    meta.set(`/org/${o.id}`, { lastmod: o.updated_at, images: o.logo_svg ? [o.logo_svg] : [] });
  }

  // Filters reduce the payload; shared predicates also validate parent policy.
  // Do not rely on RLS to enforce indexing: readable direct links may be unlisted.
  const queues = await read('queues', {
    select: 'id,status,visibility,is_indexable,updated_at,cover_image_url,organizations(status,is_indexable)',
    status: 'eq.active',
    visibility: 'eq.listed',
    organization_id: 'not.is.null',
    is_indexable: 'eq.true',
    limit: '5000',
  });
  for (const q of queues) {
    if (!queueIndexable(q)) continue;
    meta.set(`/queues/${q.id}`, {
      lastmod: q.updated_at,
      images: q.cover_image_url ? [q.cover_image_url] : [],
    });
  }

  const events = await read('attendance_occurrences', {
    select: 'id,status,updated_at,queues!inner(status,visibility,is_indexable,cover_image_url,organizations(status,is_indexable))',
    status: 'eq.active',
    'queues.is_indexable': 'eq.true',
    limit: '5000',
  });
  for (const e of events) {
    if (!eventIndexable(e)) continue;
    meta.set(`/events/${e.id}`, {
      lastmod: e.updated_at,
      images: e.queues?.cover_image_url ? [e.queues.cover_image_url] : [],
    });
  }

  return meta;
}

async function main() {
  assertDeployableSiteUrl();
  if (!existsSync(DIST)) throw new Error('dist/ not found — run `expo export --platform web` first');
  if (!SUPABASE_URL || !ANON) throw new Error('Missing EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY');

  const pruned = pruneArtifacts(DIST);

  const languages = await rest('languages', {
    select: 'code,rtl',
    enabled: 'eq.true',
    order: 'sort_order.asc',
  });
  const knownLocales = new Set(languages.map((l) => l.code));

  const byLocale = scanDist(DIST, knownLocales);
  if (byLocale.size === 0) throw new Error('[seo] no exported locale directories found in dist/');

  const indexable = await indexableMeta();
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
    `[seo] pruned ${pruned} artifacts; locales: ${locales.join(', ')}; ${urlCount} urls across ${locales.length} sitemaps; ${rewritten} html files localized; robots.txt written`,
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
