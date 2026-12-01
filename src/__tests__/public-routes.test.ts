import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards the SEO contract for the public `[locale]` tree: every indexable
 * dynamic route must (a) pre-render via `generateStaticParams` and (b) emit
 * metadata (`SeoHead` or the `EntitySeo` wrapper). This is the invariant that
 * broke when the real screens were merged over the thin SEO pages.
 */
const LOCALE_DIR = join(process.cwd(), 'src', 'app', '[locale]');

// Dynamic pages that must be crawlable. `book`/`watch` are user-action screens
// (no static HTML, not indexed) and are intentionally excluded.
const SEO_PAGES = [
  'queues/[id].tsx',
  'browse/[category].tsx',
  'events/[id].tsx',
  'org/[id].tsx',
  'solutions/[industry].tsx',
];

describe('public route SEO coverage', () => {
  it('renders the header brand once inside the shared home link', () => {
    const header = readFileSync(join(process.cwd(), 'src/components/header-left.tsx'), 'utf8');
    const layout = readFileSync(join(LOCALE_DIR, '_layout.tsx'), 'utf8');
    expect(header.match(/>\s*attnd\.io\s*</g)).toHaveLength(1);
    expect(layout).toContain('<HeaderLeft />');
    expect(layout).not.toMatch(/>attnd\.io</);
  });

  it('hides the stack header title on the public browse hub', () => {
    const layout = readFileSync(join(LOCALE_DIR, '_layout.tsx'), 'utf8');
    expect(layout).toContain(
      '<Stack.Screen name="browse" options={{ headerTitle: () => null }} />',
    );
    expect(layout).not.toContain('<Stack.Screen name="browse" options={{ title:');
  });

  it('every public dynamic route exports generateStaticParams', () => {
    for (const rel of SEO_PAGES) {
      const src = readFileSync(join(LOCALE_DIR, ...rel.split('/')), 'utf8');
      expect(src).toMatch(/export\s+(async\s+)?function\s+generateStaticParams/);
    }
  });

  it('every public dynamic route renders metadata', () => {
    for (const rel of SEO_PAGES) {
      const src = readFileSync(join(LOCALE_DIR, ...rel.split('/')), 'utf8');
      expect(src).toMatch(/<SeoHead|<EntitySeo/);
    }
  });

  it('the public home renders metadata and the anonymous product nav', () => {
    const src = readFileSync(join(LOCALE_DIR, 'index.tsx'), 'utf8');
    expect(src).toMatch(/<SeoHead/);
    expect(src).toContain('<PublicNav />');
  });

  it('the solutions hub renders metadata', () => {
    const src = readFileSync(join(LOCALE_DIR, 'solutions.tsx'), 'utf8');
    expect(src).toMatch(/<SeoHead/);
  });

  it('the about, help and download pages render metadata', () => {
    for (const page of ['about.tsx', 'help.tsx', 'download.tsx']) {
      const src = readFileSync(join(LOCALE_DIR, page), 'utf8');
      expect(src).toMatch(/<SeoHead/);
    }
  });

  it('the public marketing pages render metadata and locale-bound links', () => {
    for (const page of [
      'queue-management.tsx',
      'appointment-booking.tsx',
      'event-registration.tsx',
    ]) {
      const src = readFileSync(join(LOCALE_DIR, page), 'utf8');
      expect(src).toContain('MarketingLandingPage');
    }
    for (const rel of [
      'src/components/marketing/landing-page.tsx',
      'src/app/[locale]/pricing.tsx',
    ]) {
      const src = readFileSync(join(process.cwd(), ...rel.split('/')), 'utf8');
      expect(src).toMatch(/<SeoHead/);
      const links = src
        .split('\n')
        .map((line) => /(?:href|titleHref)=\{[^}]*lhref\(([^)]*)\)/.exec(line))
        .filter((m): m is RegExpExecArray => m !== null);
      expect(links.length).toBeGreaterThan(0);
      for (const match of links) {
        expect(match[1]).toContain('locale');
      }
    }
  });

  it('keeps the retired organization catalog as a noindex redirect without a second export', () => {
    const alias = readFileSync(join(LOCALE_DIR, 'browse', 'org', '[id].tsx'), 'utf8');
    expect(alias).toContain('<Redirect');
    expect(alias).toContain('<NoIndexHead />');
    expect(alias).not.toMatch(/generateStaticParams|<EntitySeo|<SeoHead/);
    expect(readFileSync(join(process.cwd(), 'public', '_redirects'), 'utf8')).toContain(
      '/:locale/browse/org/:id /:locale/org/:id 301',
    );
  });

  it('redirects the bare domain to the default-locale home instead of serving the noindex shell', () => {
    const redirects = readFileSync(join(process.cwd(), 'public', '_redirects'), 'utf8');
    expect(redirects).toContain('/ /en/ 301');
    // First match wins on the static hosts; the root rule must precede all others.
    expect(redirects.trimStart().startsWith('#')).toBe(true);
    const firstRule = redirects
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('#'));
    expect(firstRule).toBe('/ /en/ 301');
  });

  it('redirects locale-less legal and news to their final trailing-slash URLs', () => {
    const redirects = readFileSync(join(process.cwd(), 'public', '_redirects'), 'utf8');
    expect(redirects).toContain('/legal /en/legal/ 308');
    expect(redirects).toContain('/news /en/news/ 308');
  });

  it('the locale layout pre-renders the build-resolved language set', () => {
    const src = readFileSync(join(LOCALE_DIR, '_layout.tsx'), 'utf8');
    expect(src).toMatch(/generateStaticParams/);
    // DB-driven + published resources, not a hardcoded list (see resolveBuildLanguages).
    expect(src).toMatch(/resolveBuildLanguages/);
  });

  it('does not leave stray routes outside the locale tree', () => {
    // The customer screens must not reappear under (app)/user (duplicates).
    const appDir = join(process.cwd(), 'src', 'app', '(app)', 'user');
    const entries = statSync(appDir, { throwIfNoEntry: false }) ? readdirSync(appDir) : [];
    expect(entries).not.toContain('queues');
    expect(entries).not.toContain('browse');
  });

  it('keeps every route group under [locale] (only the legacy attendance redirect is unprefixed)', () => {
    const appDir = join(process.cwd(), 'src', 'app');
    const dirs = readdirSync(appDir)
      .filter((name) => statSync(join(appDir, name)).isDirectory())
      .sort();
    expect(dirs).toEqual(['[locale]', 'attendance']);
  });

  // `lhref` reads the active locale from a mirror that only tracks the client,
  // so at export time every locale would bake `/en/...` links into its
  // prerendered HTML. Pages whose links land in that HTML must pass the URL
  // locale explicitly.
  it('every rendered public link binds the URL locale', () => {
    const pages = [...SEO_PAGES, 'index.tsx', 'browse.tsx', 'features.tsx', 'features/[kind].tsx', 'how-it-works.tsx'];
    for (const rel of pages) {
      const src = readFileSync(join(LOCALE_DIR, ...rel.split('/')), 'utf8');
      const rendered = src
        .split('\n')
        .map((line) => /(?:href|titleHref)=\{[^}]*lhref\(([^)]*)\)/.exec(line))
        .filter((m): m is RegExpExecArray => m !== null);
      // Event links live in the shared page renderer; its title is plain text.
      if (rel !== 'events/[id].tsx') expect(rendered.length).toBeGreaterThan(0);
      for (const m of rendered) {
        if (!m[1].includes('locale')) {
          throw new Error(`${rel}: rendered href without the URL locale → ${m[0].trim()}`);
        }
      }
    }
  });

  // The shared public chrome renders on every indexable page: the header logo
  // is a real link home, the shell's brand too. Their hrefs are baked per
  // locale at export, so the URL locale must come from the path, not from the
  // client locale mirror.
  it('the public header logo and shell brand links carry the URL locale', () => {
    const header = readFileSync(
      join(process.cwd(), 'src', 'components', 'header-left.tsx'),
      'utf8',
    );
    expect(header).toMatch(/const locale = pathname\.split\('\/'\)\[1\]/);
    expect(header).toMatch(/href=\{homeForPath\(pathname, locale\)\}/);

    const shell = readFileSync(
      join(process.cwd(), 'src', 'components', 'public', 'public-shell.tsx'),
      'utf8',
    );
    expect(shell).toMatch(/const locale = pathname\.split\('\/'\)\[1\]/);
    expect(shell).toMatch(/href=\{lhref\('\/', locale\)\}/);
  });
});

it('internal preview, verification and queue operator routes emit noindex in every rendered branch', () => {
  for (const route of [
    'operations-preview.tsx',
    'q/[code].tsx',
    'verify/[queueId]/[code].tsx',
    'queues/[id]/operator.tsx',
    'queues/[id]/operator/sign-in.tsx',
    'queues/[id]/operator/sign-up.tsx',
  ]) {
    const source = readFileSync(join(LOCALE_DIR, ...route.split('/')), 'utf8');
    expect(source).toContain('<NoIndexHead />');
  }
});

it('public navigational cards use crawlable PublicLink anchors, not router pushes', () => {
  for (const rel of [
    'src/components/event-card.tsx',
    'src/components/service-card.tsx',
    'src/components/next-attendance-event.tsx',
    'src/components/header-locale-auth.tsx',
    'src/components/public/organization-profile.tsx',
  ]) {
    const source = readFileSync(join(process.cwd(), ...rel.split('/')), 'utf8');
    expect(source).toContain('PublicLink');
    expect(source).not.toMatch(/router\.(push|replace)\(/);
  }
});
