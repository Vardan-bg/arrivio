import {
  SITE,
  alternates,
  localized,
  robotsTxt,
  sitemapXml,
  translationLocales,
} from '../../scripts/generate-web-seo.mjs';

describe('generate-web-seo', () => {
  it('localizes paths under the site origin', () => {
    expect(localized('en', '/')).toBe(`${SITE}/en`);
    expect(localized('fr', '/browse/food')).toBe(`${SITE}/fr/browse/food`);
  });

  it('builds hreflang alternates including x-default', () => {
    const alts = alternates(['en', 'fr'], '/browse/food', 'en');
    expect(alts).toEqual([
      { hreflang: 'en', href: `${SITE}/en/browse/food` },
      { hreflang: 'fr', href: `${SITE}/fr/browse/food` },
      { hreflang: 'x-default', href: `${SITE}/en/browse/food` },
    ]);
  });

  it('collects only locales that actually have translated text', () => {
    expect(
      translationLocales('en', [
        { locale: 'fr', name: 'Salon' },
        { locale: 'de', name: null, description: null },
      ]),
    ).toEqual(['en', 'fr']);
  });

  it('renders a sitemap with loc, lastmod and alternates', () => {
    const xml = sitemapXml([
      {
        loc: `${SITE}/en`,
        lastmod: '2026-01-02T03:04:05.000Z',
        alternates: alternates(['en', 'fr'], '/', 'en'),
      },
    ]);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<urlset');
    expect(xml).toContain(`<loc>${SITE}/en</loc>`);
    expect(xml).toContain('<lastmod>2026-01-02T03:04:05.000Z</lastmod>');
    expect(xml).toContain('<xhtml:link rel="alternate" hreflang="fr"');
    expect(xml).toContain('hreflang="x-default"');
  });

  it('renders robots.txt allowing public and disallowing internal routes', () => {
    const txt = robotsTxt();
    expect(txt).toContain('User-agent: *');
    expect(txt).toContain('Allow: /');
    expect(txt).toContain('Disallow: /owner');
    expect(txt).toContain('Disallow: /admin');
    expect(txt).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  });
});
