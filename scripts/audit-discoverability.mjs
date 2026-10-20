import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

function filesIn(root) {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(root, entry.name);
    return entry.isDirectory() ? filesIn(path) : [path];
  });
}

function attributes(tag) {
  return Object.fromEntries(
    [...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [
      m[1].toLowerCase(),
      (m[2] ?? m[3]).replaceAll('&amp;', '&'),
    ]),
  );
}

export function inspectHtml(html, path) {
  const issues = [];
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => attributes(m[0]));
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => attributes(m[0]));
  const robots = metas
    .filter((m) => m.name === 'robots')
    .map((m) => m.content ?? '')
    .join(',');
  const indexable = !/\bnoindex\b/i.test(robots);
  const canonical = links.find((link) => link.rel === 'canonical')?.href ?? null;
  const locale = attributes(html.match(/<html\b[^>]*>/i)?.[0] ?? '').lang ?? null;
  const jsonLd = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (attributes(match[1]).type !== 'application/ld+json') continue;
    try {
      const value = JSON.parse(match[2]);
      jsonLd.push(...(Array.isArray(value) ? value : [value]));
    } catch {
      issues.push('invalid_jsonld');
    }
  }
  if (indexable) {
    if (!canonical) issues.push('missing_canonical');
    if (!locale) issues.push('missing_language');
    if (!/<title\b[^>]*>[^<]+<\/title>/i.test(html)) issues.push('missing_title');
    if (!metas.some((m) => m.name === 'description' && m.content))
      issues.push('missing_description');
    if (/\/(org|queues|events)\/[^/]+$/.test(path) && !jsonLd.length)
      issues.push('missing_entity_jsonld');
  }
  for (const node of jsonLd) {
    if (node['@type'] !== 'Event') continue;
    if ('remainingAttendeeCapacity' in node) issues.push('static_availability');
    if (node.offers?.availability) issues.push('static_offer_availability');
    if (!node.startDate || !node.endDate) issues.push('missing_event_dates');
  }
  return { path, locale, canonical, indexable, jsonLd, issues };
}

/** Inspect only the built artifact. No privileged DB access or external provider calls. */
export function auditExport(directory) {
  const root = resolve(directory);
  if (!existsSync(root)) throw new Error('Export directory does not exist');
  const files = filesIn(root);
  const pages = files
    .filter((file) => file.endsWith('.html'))
    .map((file) => {
      const path =
        '/' +
        relative(root, file)
          .replaceAll('\\', '/')
          .replace(/(?:\/index)?\.html$/, '');
      return inspectHtml(readFileSync(file, 'utf8'), path);
    });
  const indexablePages = pages.filter((page) => page.indexable);
  const sitemapUrls = new Set(
    files
      .filter((file) => /[\\/]sitemaps[\\/].+\.xml$/.test(file))
      .flatMap((file) =>
        [...readFileSync(file, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) =>
          m[1].replaceAll('&amp;', '&'),
        ),
      ),
  );
  for (const page of pages) {
    if (
      page.canonical &&
      new URL(page.canonical).pathname === page.path &&
      sitemapUrls.has(page.canonical) &&
      !page.indexable
    )
      page.issues.push('noindex_in_sitemap');
    if (page.indexable && page.canonical && !sitemapUrls.has(page.canonical))
      page.issues.push('indexable_missing_from_sitemap');
    for (const node of page.jsonLd) {
      if (node.url && page.canonical && node['@type'] === 'Event' && node.url !== page.canonical)
        page.issues.push('event_canonical_mismatch');
    }
  }
  const canonicals = new Set(indexablePages.map((page) => page.canonical).filter(Boolean));
  const orphanUrls = [...sitemapUrls].filter((url) => !canonicals.has(url));
  const issues = pages.flatMap((page) => page.issues.map((code) => ({ path: page.path, code })));
  issues.push(
    ...orphanUrls.map((url) => ({
      path: new URL(url).pathname,
      code: 'sitemap_without_indexable_html',
    })),
  );
  const identity = files
    .filter((file) => /\.(html|xml|txt)$/.test(file))
    .sort()
    .map((file) => [
      relative(root, file).replaceAll('\\', '/'),
      createHash('sha256').update(readFileSync(file)).digest('hex'),
    ]);
  return {
    version: 1,
    measuredAt: new Date().toISOString(),
    artifactHash: createHash('sha256').update(JSON.stringify(identity)).digest('hex'),
    files: files.length,
    bytes: files.reduce((sum, file) => sum + statSync(file).size, 0),
    largestFileBytes: Math.max(0, ...files.map((file) => statSync(file).size)),
    htmlPages: pages.length,
    indexablePages: indexablePages.length,
    sitemapUrls: sitemapUrls.size,
    locales: [...new Set(indexablePages.map((page) => page.locale).filter(Boolean))].sort(),
    entities: Object.fromEntries(
      ['Organization', 'Service', 'Event'].map((type) => [
        type,
        indexablePages.filter((page) => page.jsonLd.some((node) => node['@type'] === type)).length,
      ]),
    ),
    issues,
    limits: { filesFree: 20_000, fileBytes: 25 * 1024 * 1024 },
    hostingVerified: false,
  };
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/audit-discoverability.mjs')) {
  const args = process.argv.slice(2);
  const value = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
  const report = auditExport(value('--dist', 'dist'));
  const output = value('--output', '.tmp/discoverability-audit.json');
  mkdirSync(dirname(resolve(output)), { recursive: true });
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ...report, issues: report.issues.length, output }, null, 2));
  if (args.includes('--strict') && report.issues.length) process.exitCode = 1;
}
