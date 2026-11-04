import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

type DiscoveryPage = {
  url: string;
  document?: { kind: 'queue' | 'event' | 'organization'; locale: string; id: string };
};

const dist = process.env.QUEUE_CONTENT_EXPORT_DIR ?? 'dist';

/** Static routes plus one exported page of each public entity kind and locale. */
function representativeRoutes(): string[] {
  const manifest = JSON.parse(
    readFileSync(resolve(dist, '.well-known/attndio-discovery.json'), 'utf8'),
  ) as { pages: DiscoveryPage[] };
  const routes = new Set(['/en', '/en/features', '/en/browse', '/en/legal/privacy']);
  const localized = manifest.pages.find((page) => page.document && page.document.locale !== 'en');
  if (localized) routes.add(new URL(localized.url).pathname);
  for (const kind of ['queue', 'event', 'organization'] as const) {
    const page = manifest.pages.find(
      (target) => target.document?.locale === 'en' && target.document.kind === kind,
    );
    if (page) routes.add(new URL(page.url).pathname);
  }
  return [...routes];
}

test('exported public routes hydrate without React hydration errors', async ({
  browser,
  baseURL,
}) => {
  const routes = representativeRoutes();
  expect(routes.length).toBeGreaterThanOrEqual(6);

  for (const route of routes) {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => {
      if (/hydrati|#418|#423/i.test(error.message)) errors.push(`pageerror: ${error.message}`);
    });
    page.on('console', (message) => {
      if (message.type() === 'error' && /hydrati|#418|#423/i.test(message.text()))
        errors.push(`console: ${message.text()}`);
    });
    try {
      const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
      expect(response?.status(), route).toBe(200);
      // A fiber on a server-rendered anchor proves the client actually hydrated.
      await page.waitForFunction(
        () =>
          Boolean(
            [...document.querySelectorAll('a')].some((anchor) =>
              Object.keys(anchor).some((key) => key.startsWith('__reactFiber$')),
            ),
          ),
        undefined,
        { timeout: 15_000 },
      );
      // Hydration errors surface while React claims the tree; settle briefly so
      // nested suspense boundaries are included too.
      await page.waitForTimeout(500);
      expect(errors, route).toEqual([]);
      // Inspect the actual web DOM: mocking expo-image missed its use of
      // accessibilityLabel (rather than alt) for the underlying img element.
      const missingAlt = await page.locator('img:not([alt])').count();
      expect(missingAlt, `${route}: every image has an explicit alt`).toBe(0);
      const flagFit = await page.locator('img[src*="flagcdn.com"]').evaluateAll((images) =>
        images.map((image) => getComputedStyle(image).objectFit),
      );
      expect(flagFit.every((fit) => fit === 'contain'), route).toBe(true);
      if (route === '/en') {
        await expect(page.getByRole('link', { name: 'attnd.io', exact: true }).first()).toHaveAttribute('href', '/en');
        await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', /^\/en\/sign-in/);
      }
    } finally {
      await context.close();
    }
  }
});

test('static HTML revalidates while fingerprinted bundles are immutable', async ({ request }) => {
  const html = await request.get('/en');
  expect(html.headers()['cache-control']).toBe('no-cache');
  const source = await html.text();
  const script = source.match(/src="([^\"]*\/_expo\/static\/js\/web\/entry-[^\"]+\.js)"/);
  expect(script).not.toBeNull();
  const bundle = await request.get(script![1]);
  expect(bundle.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
});
