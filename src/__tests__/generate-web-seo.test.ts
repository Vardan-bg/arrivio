import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ENGLISH_ONLY_PATHS,
  SITE,
  alternates,
  assertDeployableSiteUrl,
  assertSitemapTargets,
  buildLocaleEntries,
  createAppShell,
  headersFile,
  indexableMeta,
  injectSeoLangs,
  injectStaticIndexing,
  latestIso,
  localeHydrationScript,
  localized,
  normalizeStorageUrl,
  normalizeStorageUrls,
  pruneArtifacts,
  robotsTxt,
  rest,
  rootLocaleConfig,
  scanDist,
  sitemapIndexXml,
  sitemapXml,
  webSecurityHeaders,
} from '../../scripts/generate-web-seo.mjs';

function fixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'attndio-seo-'));
  mkdirSync(join(dir, 'en', 'org'), { recursive: true });
  mkdirSync(join(dir, 'hy', 'org'), { recursive: true });
  mkdirSync(join(dir, 'zz', 'org'), { recursive: true });
  writeFileSync(join(dir, 'en.html'), '<html></html>');
  writeFileSync(join(dir, 'en', 'org', '1.html'), '<html></html>');
  writeFileSync(join(dir, 'en', 'org', '2.html'), '<html></html>');
  writeFileSync(join(dir, 'hy', 'index.html'), '<html></html>');
  writeFileSync(join(dir, 'hy', 'org', '1.html'), '<html></html>');
  writeFileSync(join(dir, 'zz', 'org', '1.html'), '<html></html>'); // unknown locale
  return dir;
}

describe('generate-web-seo', () => {
  it('paginates editorial records beyond the PostgREST response cap', async () => {
    const rows = Array.from({ length: 1001 }, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    }));
    const previousFetch = global.fetch;
    const fetcher = jest.fn(async (input: unknown) => {
      const url = new URL(String(input), 'https://data.test');
      const cursor = url.searchParams.get('id')?.replace(/^gt\./, '') ?? '';
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 1000), 1000);
      return { ok: true, json: async () => rows.filter((row) => row.id > cursor).slice(0, limit) };
    });
    global.fetch = fetcher as unknown as typeof fetch;
    try {
      expect(await rest('editorial_events', { select: 'id', limit: '10000' })).toEqual(rows);
      expect(fetcher).toHaveBeenCalledTimes(4);
    } finally {
      global.fetch = previousFetch;
    }
  });
  it('rewrites stored Storage origins to the deployed Supabase project', () => {
    const project = 'https://supabase.attnd.io';
    expect(
      normalizeStorageUrls(
        '{"cover":"http://pc.tail45dfdb.ts.net:54321/storage/v1/object/public/queue-covers/a/b.jpg"}',
        project,
      ),
    ).toBe('{"cover":"https://supabase.attnd.io/storage/v1/object/public/queue-covers/a/b.jpg"}');
    expect(
      normalizeStorageUrls(
        '<img src="https://old-ref.supabase.co/storage/v1/object/sign/x.jpg?token=1">',
        project,
      ),
    ).toBe('<img src="https://supabase.attnd.io/storage/v1/object/sign/x.jpg?token=1">');
    expect(normalizeStorageUrls('<img src="/storage/v1/object/public/x.jpg">', project)).toBe(
      '<img src="https://supabase.attnd.io/storage/v1/object/public/x.jpg">',
    );
    // Non-storage URLs are not rewritten.
    expect(normalizeStorageUrls('<img src="https://cdn.example/x.jpg">', project)).toBe(
      '<img src="https://cdn.example/x.jpg">',
    );
    expect(normalizeStorageUrl(null, project)).toBeNull();
  });

  it('localizes paths under the site origin', () => {
    expect(localized('en', '/')).toBe(`${SITE}/en/`);
    expect(localized('fr', '/browse/food')).toBe(`${SITE}/fr/browse/food`);
  });

  it('refuses to bake a dev origin into a deployable export', () => {
    expect(
      assertDeployableSiteUrl({ EXPO_PUBLIC_SITE_URL: 'https://attnd.io' }, 'https://attnd.io'),
    ).toBe('https://attnd.io');

    // A local preview build opts out explicitly (and only with "1").
    expect(
      assertDeployableSiteUrl(
        { EXPO_PUBLIC_SITE_URL: 'http://localhost:8081', SEO_ALLOW_DEV_SITE_URL: '1' },
        SITE,
      ),
    ).toBe(SITE);
    expect(() =>
      assertDeployableSiteUrl({
        EXPO_PUBLIC_SITE_URL: 'http://localhost:8081',
        SEO_ALLOW_DEV_SITE_URL: 'true',
      }),
    ).toThrow(/cannot point/);

    // Missing or loopback origins fail the build.
    expect(() => assertDeployableSiteUrl({})).toThrow(/EXPO_PUBLIC_SITE_URL is not set/);
    expect(() =>
      assertDeployableSiteUrl({ EXPO_PUBLIC_SITE_URL: 'http://localhost:8081' }),
    ).toThrow(/cannot point/);
    expect(() =>
      assertDeployableSiteUrl({ EXPO_PUBLIC_SITE_URL: 'http://127.0.0.1:3000/' }),
    ).toThrow(/cannot point/);
  });

  it('builds a non-hydrating noindex app shell with locale bootstrap', () => {
    const source =
      '<!DOCTYPE html><html lang="en"><head><title data-rh="true"></title>' +
      '<script type="module">globalThis.__EXPO_ROUTER_HYDRATE__=true;</script></head>' +
      '<body><div id="root"></div><script src="/_expo/static/js/web/entry.js"></script></body></html>';

    const shell = createAppShell(
      source,
      [
        { code: 'en', rtl: false },
        { code: 'ar', rtl: true },
      ],
      ['en'],
    );

    expect(shell).not.toContain('__EXPO_ROUTER_HYDRATE__');
    expect(shell).toContain('<meta name="robots" content="noindex,follow"/>');
    expect(shell).toContain('<title>attnd.io</title>');
    expect(shell).toContain('document.documentElement.dir');
    expect(shell).toContain('"ar":true');
    expect(shell).toContain('__ATTNDIO_SPA_SHELL__');
    expect(shell).toContain('id="__seo_langs__"');
    expect(shell).toContain('["en"]');
    expect(shell).toContain('/_expo/static/js/web/entry.js');
    expect(createAppShell(shell, [{ code: 'en', rtl: false }], ['en'])).toBe(
      createAppShell(source, [{ code: 'en', rtl: false }], ['en']),
    );
  });

  it('injects stable SEO maps outside React Head and replaces stale values', () => {
    const html = '<html><head></head><body></body></html>';
    const withLangs = injectSeoLangs(html, ['en', 'es']);
    expect(withLangs).toContain('id="__seo_langs__"');
    expect(withLangs).toContain('["en","es"]');
    expect(injectSeoLangs(withLangs, ['en'])).toContain('["en"]');
    expect([...injectSeoLangs(withLangs, ['en']).matchAll(/id="__seo_langs__"/g)]).toHaveLength(1);

    const withIndex = injectStaticIndexing(withLangs, { '/': true, '/features': false });
    expect(withIndex).toContain('id="__seo_static_index__"');
    expect(withIndex).toContain('"/features":false');
  });

  it('refuses to build an app shell without the root mount point', () => {
    expect(() => createAppShell('<html><head><title>x</title></head><body></body></html>')).toThrow(
      /no #root mount point/,
    );
  });

  it('fails when a sitemap URL has no exported target', () => {
    const dir = fixture();
    const byLocale = scanDist(dir, new Set(['en', 'hy']));
    const entries = buildLocaleEntries(byLocale, new Map([['/', {}]]), 'en');
    expect(() => assertSitemapTargets(dir, entries)).not.toThrow();

    entries.set('en', [
      {
        loc: `${SITE}/en/org/missing`,
        alternates: [],
        images: [],
      },
    ]);
    expect(() => assertSitemapTargets(dir, entries)).toThrow(/no exported target/);
  });

  it('accepts directory index exports and flat HTML exports for the same news route', () => {
    const dir = fixture();
    mkdirSync(join(dir, 'en', 'news'), { recursive: true });
    writeFileSync(join(dir, 'en', 'news', 'index.html'), '<html>Editorial picks</html>');
    writeFileSync(join(dir, 'hy', 'news.html'), '<html>Editorial picks</html>');
    const byLocale = scanDist(dir, new Set(['en', 'hy']));
    const entries = buildLocaleEntries(byLocale, new Map([['/news', {}]]), 'en');
    expect(entries.get('en')?.[0].loc).toBe(`${SITE}/en/news`);
    expect(
      entries
        .get('en')?.[0]
        .alternates.map((alternate: { hreflang: string }) => alternate.hreflang),
    ).toEqual(['en', 'hy', 'x-default']);
    expect(() => assertSitemapTargets(dir, entries)).not.toThrow();
  });

  it('builds hreflang alternates including x-default', () => {
    expect(alternates(['en', 'fr'], '/browse/food', 'en')).toEqual([
      { hreflang: 'en', href: `${SITE}/en/browse/food` },
      { hreflang: 'fr', href: `${SITE}/fr/browse/food` },
      { hreflang: 'x-default', href: `${SITE}/en/browse/food` },
    ]);
  });

  it('stamps static sitemap entries with the locale-publish time', async () => {
    const rows: Record<string, unknown[]> = {
      static_route_indexing: [
        { route_id: 'static:/pricing', is_indexable: true, updated_at: '2026-11-20T00:00:00Z' },
      ],
      organizations: [],
      queues: [],
      attendance_occurrences: [],
      editorial_events: [],
    };
    const read = async (resource: string) => rows[resource] ?? [];
    const freshness = '2026-11-24T19:35:00.000Z';
    expect(latestIso(null, 'bad', '2026-11-21T00:00:00Z', freshness)).toBe(freshness);
    expect(latestIso(undefined)).toBeNull();
    const meta = await indexableMeta(read, freshness);
    expect(meta.get('/pricing')?.lastmod).toBe(freshness);
  });

  it('lists English-only legal pages once, without hreflang', () => {
    const byLocale = new Map([
      ['en', new Set(['/legal', '/legal/privacy'])],
      ['hy', new Set(['/legal', '/legal/privacy'])],
    ]);
    const entries = buildLocaleEntries(
      byLocale,
      new Map([
        ['/legal/', {}],
        ['/legal/privacy', {}],
      ]),
      'en',
    );
    expect(entries.get('hy')).toHaveLength(0);
    expect(entries.get('en')!.map((u: { loc: string }) => u.loc).sort()).toEqual([
      `${SITE}/en/legal/`,
      `${SITE}/en/legal/privacy`,
    ]);
    expect(
      entries.get('en')!.every((u: { alternates: unknown[] }) => u.alternates.length === 0),
    ).toBe(true);
  });

  it('lists the translated 2027 guides for every locale with hreflang alternates', () => {
    expect(ENGLISH_ONLY_PATHS.has('/best/')).toBe(false);
    expect(ENGLISH_ONLY_PATHS.has('/best/queue-management-2027')).toBe(false);

    const path = '/best/queue-management-2027';
    const byLocale = new Map([
      ['en', new Set([path])],
      ['es', new Set([path])],
    ]);
    const entries = buildLocaleEntries(byLocale, new Map([[path, {}]]), 'en');
    const es = entries.get('es')!;
    expect(es).toHaveLength(1);
    expect(es[0].loc).toBe(`${SITE}/es${path}`);
    expect(es[0].alternates.map((alternate: { hreflang: string }) => alternate.hreflang)).toEqual([
      'en',
      'es',
      'x-default',
    ]);
  });

  it('never advertises a retired organization alias even if stale flags and HTML still exist', () => {
    const byLocale = new Map([
      ['en', new Set(['/org/one', '/browse/org/one'])],
      ['es', new Set(['/org/one', '/browse/org/one'])],
    ]);
    const entries = buildLocaleEntries(
      byLocale,
      new Map([
        ['/org/one', {}],
        ['/browse/org/one', {}],
      ]),
      'en',
    );
    for (const urls of entries.values()) {
      expect(urls).toHaveLength(1);
      expect(urls[0].loc).not.toContain('/browse/org/');
      expect(
        urls[0].alternates.every(
          (alternate: { href: string }) => !alternate.href.includes('/browse/org/'),
        ),
      ).toBe(true);
    }
    const dir = fixture();
    mkdirSync(join(dir, 'en', 'browse', 'org'), { recursive: true });
    writeFileSync(join(dir, 'en', 'browse', 'org', 'one.html'), '<html>Retired copy</html>');
    pruneArtifacts(dir);
    expect(existsSync(join(dir, 'en', 'browse', 'org'))).toBe(false);
  });

  it('scans the exported artifact per locale and ignores unknown locales', () => {
    const dir = fixture();
    writeFileSync(join(dir, 'app-shell.html'), '<html></html>');
    const byLocale = scanDist(dir, new Set(['en', 'hy']));
    expect([...byLocale.keys()].sort()).toEqual(['en', 'hy']);
    expect([...byLocale.get('en')].sort()).toEqual(['/', '/org/1', '/org/2']);
    expect([...byLocale.get('hy')].sort()).toEqual(['/', '/org/1']);
  });

  it('emits alternates only for locales that exported the path, and skips non-indexable', () => {
    const byLocale = scanDist(fixture(), new Set(['en', 'hy']));
    const indexable = new Map([
      ['/', { lastmod: undefined, images: [] }],
      // /org/2 excluded
      [
        '/org/1',
        { lastmod: '2026-01-02T03:04:05.000Z', images: ['https://img.example/cover.jpg'] },
      ],
    ]);
    const entries = buildLocaleEntries(byLocale, indexable, 'en');

    const en = entries.get('en')!;
    expect(en.map((u: { loc: string }) => u.loc).sort()).toEqual([
      `${SITE}/en/`,
      `${SITE}/en/org/1`,
    ]);
    const org1 = en.find((u: { loc: string }) => u.loc.endsWith('/org/1'))!;
    expect(org1.lastmod).toBe('2026-01-02T03:04:05.000Z');
    expect(org1.images).toEqual(['https://img.example/cover.jpg']);
    const hreflangs = org1.alternates.map((a: { hreflang: string }) => a.hreflang);
    expect(hreflangs).toEqual(['en', 'hy', 'x-default']);

    // The home exists in both locales; /org/1 alternates exist only where exported.
    const hy = entries.get('hy')!;
    expect(hy.map((u: { loc: string }) => u.loc).sort()).toEqual([
      `${SITE}/hy/`,
      `${SITE}/hy/org/1`,
    ]);
  });

  it('prunes route-group duplicates and literal [param] artifacts', () => {
    const dir = fixture();
    mkdirSync(join(dir, 'en', '(app)', 'admin'), { recursive: true });
    writeFileSync(join(dir, 'en', '(app)', 'admin', 'seo.html'), '<html></html>');
    mkdirSync(join(dir, '(auth)'), { recursive: true });
    writeFileSync(join(dir, '(auth)', 'sign-in.html'), '<html></html>');
    writeFileSync(join(dir, 'en', 'org', '[id].html'), '<html></html>');

    const removed = pruneArtifacts(dir);
    expect(removed).toBeGreaterThanOrEqual(3);
    expect(existsSync(join(dir, 'en', '(app)'))).toBe(false);
    expect(existsSync(join(dir, '(auth)'))).toBe(false);
    expect(existsSync(join(dir, 'en', 'org', '[id].html'))).toBe(false);
    // Real pages survive.
    expect(existsSync(join(dir, 'en', 'org', '1.html'))).toBe(true);
  });

  it('renders a urlset and a sitemap index', () => {
    const xml = sitemapXml([
      {
        loc: `${SITE}/en/`,
        alternates: alternates(['en', 'hy'], '/', 'en'),
        images: ['https://img.example/cover.jpg'],
      },
    ]);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<urlset');
    expect(xml).toContain(`<loc>${SITE}/en/</loc>`);
    expect(xml).toContain(`href="${SITE}/hy/"`);
    expect(xml).toContain('hreflang="hy"');
    expect(xml).toContain('hreflang="x-default"');
    expect(xml).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    expect(xml).toContain('<image:loc>https://img.example/cover.jpg</image:loc>');

    const index = sitemapIndexXml(['en', 'hy'], '2026-01-02T03:04:05.000Z');
    expect(index).toContain('<sitemapindex');
    expect(index).toContain(`<loc>${SITE}/sitemaps/en.xml</loc>`);
    expect(index).toContain(`<loc>${SITE}/sitemaps/hy.xml</loc>`);
    expect(index).toContain('<lastmod>2026-01-02T03:04:05.000Z</lastmod>');
  });

  it('renders compact robots.txt allowing public and disallowing internal routes', () => {
    const txt = robotsTxt();
    expect(txt).toContain('User-agent: *');
    expect(txt).toContain('Allow: /');
    expect(txt).toContain('Disallow: /owner');
    expect(txt).toContain('Disallow: /admin');
    expect(txt).toContain('Disallow: /*/owner');
    expect(txt).toContain('Allow: /*/features/owner');
    expect(txt).toContain('Allow: /*/features/consumer');
    expect(txt).toContain('Disallow: /*/verify');
    expect(txt).toContain('Disallow: /*/queues/*/operator');
    expect(txt).toContain('Disallow: /*?redirect=');
    expect(txt).not.toContain('/en/owner');
    expect(txt).toContain('Disallow: /_sitemap');
    expect(txt).toContain('Disallow: /+not-found');
    expect(txt).toContain('Disallow: /app-shell');
    expect(txt).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  });

  it.each([
    'https://public@o123.ingest.de.sentry.io/456',
    'https://public@o123.ingest.us.sentry.io/456',
    'https://public@errors.example.com/456',
  ])('allows the configured Sentry ingestion origin: %s', (dsn) => {
    const policy = Object.fromEntries(
      webSecurityHeaders({ EXPO_PUBLIC_SENTRY_DSN: dsn }),
    )['Content-Security-Policy'];
    const connect = policy.split('; ').find((directive: string) => directive.startsWith('connect-src '));
    expect(connect?.split(' ')).toContain(new URL(dsn).origin);
    expect(policy).not.toContain('public@');
    expect(policy).not.toContain('/456');
  });

  it('allows both loading and delivery of the Cloudflare analytics beacon', () => {
    const policy = Object.fromEntries(webSecurityHeaders({}))['Content-Security-Policy'];
    const directives = policy.split('; ');
    const script = directives.find((directive: string) => directive.startsWith('script-src '));
    const connect = directives.find((directive: string) => directive.startsWith('connect-src '));
    expect(script?.split(' ')).toContain('https://static.cloudflareinsights.com');
    expect(script?.split(' ')).toContain('https://www.googletagmanager.com');
    expect(connect?.split(' ')).toContain('https://cloudflareinsights.com');
    expect(connect?.split(' ')).toContain('https://www.google-analytics.com');
    expect(connect?.split(' ')).toContain('https://*.google-analytics.com');
    expect(connect?.split(' ')).toContain('https://*.analytics.google.com');
  });

  it('renders deployable security headers without localhost origins', () => {
    const headers = webSecurityHeaders({
      EXPO_PUBLIC_API_URL: 'https://api.attnd.io',
      EXPO_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
    });
    const values = Object.fromEntries(headers);
    expect(values['Strict-Transport-Security']).toContain('max-age=31536000');
    expect(values['X-Content-Type-Options']).toBe('nosniff');
    expect(values['X-Frame-Options']).toBe('DENY');
    expect(values['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(values['Content-Security-Policy']).toContain('https://api.attnd.io');
    expect(values['Content-Security-Policy']).toContain('wss://project.supabase.co');
    expect(values['Content-Security-Policy']).toContain('https://*.ingest.sentry.io');
    expect(values['Content-Security-Policy']).not.toContain('localhost');
    // Web geolocation and QR scanning are same-origin app features.
    expect(values['Permissions-Policy']).toContain('geolocation=(self)');
    expect(values['Permissions-Policy']).toContain('camera=(self)');

    const file = headersFile(headers);
    expect(file.startsWith('/*\n')).toBe(true);
    expect(file).toContain('  Content-Security-Policy: ');
    expect(file).toContain('  Strict-Transport-Security: ');

    // Path-specific rules from public/_headers (AASA/assetlinks) must survive.
    const merged = headersFile(headers, '/.well-known/apple-app-site-association\n  Content-Type: application/json\n');
    expect(merged).toContain('Content-Type: application/json');
    expect(merged).toContain('  Content-Security-Policy: ');

    // A local http preview must not upgrade its API calls to https.
    const local = Object.fromEntries(
      webSecurityHeaders({
        EXPO_PUBLIC_SITE_URL: 'http://localhost:8081',
        EXPO_PUBLIC_API_URL: 'http://pc:3000',
        EXPO_PUBLIC_SUPABASE_URL: 'http://pc:54321',
      }),
    );
    expect(local['Content-Security-Policy']).toContain('http://pc:3000');
    expect(local['Content-Security-Policy']).toContain('ws://pc:54321');
    expect(local['Content-Security-Policy']).not.toContain('upgrade-insecure-requests');
  });
});

it('keeps hashed bundles immutable and HTML revalidating in the committed headers', () => {
  const headers = readFileSync(join(process.cwd(), 'public', '_headers'), 'utf8');
  expect(headers).toContain('/_expo/static/*');
  expect(headers).toContain('/assets/*');
  expect(headers).toContain('Cache-Control: public, max-age=31536000, immutable');
  expect(headers).toContain('/*.html');
  expect(headers).toContain('Cache-Control: no-cache');
});

it('builds the root-locale allowlist from the exported locale set', () => {
  expect(rootLocaleConfig(['ru', 'en', 'es', 'ru'])).toEqual({
    default: 'en',
    locales: ['en', 'es', 'ru'],
  });
  expect(rootLocaleConfig([])).toEqual({ default: 'en', locales: ['en'] });
});

it('writes rebranded, script-safe locale hydration snapshots', () => {
  const script = localeHydrationScript('ru', {
    title: 'Arrivio',
    body: ['arrivio.app', '</script>'],
  });
  expect(script.startsWith('globalThis.__ATTNDIO_LOCALE__=')).toBe(true);
  expect(script).toContain('"code":"ru"');
  expect(script).toContain('attnd.io');
  expect(script).not.toContain('Arrivio');
  expect(script).not.toContain('</script>');
  expect(script).toContain('\\u003c/script>');
});

