import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Route } from '@playwright/test';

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
  const routes = new Set([
    '/en',
    '/en/features',
    '/en/browse',
    '/en/legal/privacy',
    '/en/sign-in',
    // Query-dependent results must appear after mount without changing the
    // prerendered markup during hydration.
    '/en/browse/search?q=Play%20Tester',
  ]);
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
      const flagFit = await page
        .locator('img[src*="flagcdn.com"]')
        .evaluateAll((images) => images.map((image) => getComputedStyle(image).objectFit));
      expect(
        flagFit.every((fit) => fit === 'contain'),
        route,
      ).toBe(true);
      if (route === '/en') {
        await expect(
          page.getByRole('link', { name: 'attnd.io', exact: true }).first(),
        ).toHaveAttribute('href', '/en');
        await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute(
          'href',
          /^\/en\/sign-in/,
        );
      }
    } finally {
      await context.close();
    }
  }
});

test('the bare domain redirects to the default-locale home instead of serving the noindex shell', async ({
  playwright,
  baseURL,
}) => {
  const request = await playwright.request.newContext({ baseURL, maxRedirects: 0 });
  try {
    const response = await request.get('/');
    expect(response.status()).toBe(301);
    expect(response.headers()['location']).toBe('/en/');
  } finally {
    await request.dispose();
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

test('public header fits small viewports before JavaScript, including RTL', async ({
  browser,
  baseURL,
}) => {
  for (const [locale, width] of [
    ['en', 320],
    ['en', 360],
    ['en', 375],
    ['en', 412],
    ['en', 768],
    ['he', 320],
    ['he', 375],
  ] as const) {
    const context = await browser.newContext({
      baseURL,
      javaScriptEnabled: false,
      viewport: { width, height: 800 },
    });
    const page = await context.newPage();
    try {
      const response = await page.goto(`/${locale}`, { waitUntil: 'load' });
      // Some local exports may not have an RTL locale enabled.
      if (locale !== 'en' && response?.status() === 404) continue;
      expect(response?.status()).toBe(200);
      const targets = await page
        .locator(
          '[data-testid="public-header-leading"] a, [data-testid="public-header-leading"] button, [data-testid="header-locale-auth"] a, [data-testid="header-locale-auth"] button',
        )
        .evaluateAll((elements) =>
          elements
            .map((element) => ({
              name: element.getAttribute('aria-label') || element.textContent,
              rect: element.getBoundingClientRect().toJSON(),
            }))
            .filter(({ rect }) => rect.width > 0 && rect.height > 0),
        );
      expect(targets.length).toBeGreaterThanOrEqual(6);
      for (const [index, target] of targets.entries()) {
        expect(target.rect.left, `${locale}/${width}: ${target.name}`).toBeGreaterThanOrEqual(0);
        expect(target.rect.right, `${locale}/${width}: ${target.name}`).toBeLessThanOrEqual(
          width + 1,
        );
        expect(
          Math.min(target.rect.width, target.rect.height),
          `${locale}/${width}: ${target.name}`,
        ).toBeGreaterThanOrEqual(24);
        for (const other of targets.slice(index + 1)) {
          const overlapX =
            Math.min(target.rect.right, other.rect.right) -
            Math.max(target.rect.left, other.rect.left);
          const overlapY =
            Math.min(target.rect.bottom, other.rect.bottom) -
            Math.max(target.rect.top, other.rect.top);
          expect(
            overlapX > 1 && overlapY > 1,
            `${locale}/${width}: ${target.name} overlaps ${other.name}`,
          ).toBe(false);
        }
      }
      await expect(page.getByTestId('home-categories')).toHaveCSS('flex-wrap', 'nowrap');
      await expect(page.getByTestId('home-category-toggle')).toBeVisible();
    } finally {
      await context.close();
    }
  }
});

test('mobile categories stay compact through hydration and region controls do not wait for IP', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 800 } });
  const page = await context.newPage();
  let ipRequest: Route | undefined;
  await page.route('**/geo/ip-region', (route) => {
    ipRequest = route;
  });
  try {
    await page.goto('/en', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('region-confirmation')).toBeVisible();
    expect(ipRequest).toBeDefined();
    await expect(page.getByTestId('home-categories')).toHaveCSS('flex-wrap', 'nowrap');
    await ipRequest!.fulfill({ status: 200, json: { success: false } });
    await page.getByTestId('home-category-toggle').click();
    await expect(page.getByTestId('home-categories-expanded')).toHaveCSS('flex-wrap', 'wrap');
    await page.getByTestId('home-category-toggle').click();
    await expect(page.getByTestId('home-categories')).toHaveCSS('flex-wrap', 'nowrap');
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByTestId('home-categories')).toHaveCSS('flex-wrap', 'wrap');
    await expect(page.getByTestId('home-category-toggle')).toBeHidden();
  } finally {
    await context.close();
  }
});

test('AI document links resolve to public Markdown with a canonical source', async ({
  request,
}) => {
  const manifest = JSON.parse(
    readFileSync(resolve(dist, '.well-known/attndio-discovery.json'), 'utf8'),
  ) as { pages: DiscoveryPage[] };
  const entity = manifest.pages.find((page) => page.document);
  expect(entity).toBeDefined();
  const path = new URL(entity!.url).pathname;
  const markdown = await request.get(`${path}.md`);
  expect(markdown.status()).toBe(200);
  expect(markdown.headers()['content-type']).toContain('text/markdown');
  expect(markdown.headers()['x-robots-tag']).toBe('noindex');
  expect(await markdown.text()).toContain(`Canonical page: ${entity!.url}`);
  const index = await request.get('/llms.txt');
  expect(await index.text()).toContain('.md)');
  const home = await request.get('/en');
  expect(await home.text()).toContain('rel="describedby"');
});

test('editorial articles publish their visible narrative, sources and author as Markdown', async ({
  browser,
  request,
  baseURL,
}) => {
  const manifest = JSON.parse(
    readFileSync(resolve(dist, '.well-known/attndio-discovery.json'), 'utf8'),
  ) as { pages: DiscoveryPage[] };
  const articles = manifest.pages.filter((page) =>
    /\/news\/[^/]+$/.test(new URL(page.url).pathname),
  );
  expect(articles.length).toBeGreaterThan(0);
  for (const article of articles) {
    const markdown = await request.get(`${new URL(article.url).pathname}.md`);
    expect(markdown.status(), article.url).toBe(200);
    expect(markdown.headers()['content-type']).toContain('text/markdown');
    expect(await markdown.text()).toContain('Independent editorial introduction');
  }
  const article =
    articles.find((page) => new URL(page.url).pathname.startsWith('/en/')) ?? articles[0];
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(new URL(article.url).pathname);
    const data = JSON.parse(
      (await page.locator('script[id^="__seo_data__:markdown:editorial:"]').textContent()) ?? '{}',
    );
    const structured = JSON.parse(
      (await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}',
    );
    expect(data.facts.find((fact: { key: string }) => fact.key === 'description')?.value).toBe(
      structured.description,
    );
    expect(data.facts.find((fact: { key: string }) => fact.key === 'author')?.value).toBe(
      structured.author.name,
    );
    const markdown = await request.get(`${new URL(article.url).pathname}.md`);
    const text = await markdown.text();
    expect(text).toContain(`Canonical page: ${article.url}`);
    expect(text).toContain('**Author:**');
    expect(text).toContain('**Source:**');
    const index = await request.get('/llms.txt');
    expect(await index.text()).toContain('## Independent event articles');
    expect(await index.text()).toMatch(/\/news\/[^)]+\.md\)/);
  } finally {
    await context.close();
  }
});

test('organization descriptions are visible without JavaScript and match structured facts', async ({
  browser,
  request,
  baseURL,
}) => {
  const manifest = JSON.parse(
    readFileSync(resolve(dist, '.well-known/attndio-discovery.json'), 'utf8'),
  ) as {
    pages: Array<{
      url: string;
      document?: { kind: string; facts: Array<{ key: string; value: string }> };
    }>;
  };
  const organization = manifest.pages.find(
    (page) =>
      page.document?.kind === 'organization' &&
      page.document.facts.some((fact) => fact.key === 'description'),
  );
  expect(organization).toBeDefined();
  const description = organization!.document!.facts.find(
    (fact) => fact.key === 'description',
  )!.value;
  const path = new URL(organization!.url).pathname;
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(path);
    await expect(page.getByTestId('organization-description')).toHaveText(description);
    const nodes = (await page.locator('script[type="application/ld+json"]').allTextContents()).map(
      (value) => JSON.parse(value),
    );
    expect(nodes.find((node) => node['@type'] === 'Organization').description).toBe(description);
    const markdown = await request.get(`${path}.md`);
    expect(markdown.status()).toBe(200);
    expect(await markdown.text()).toContain('**Description:**');
  } finally {
    await context.close();
  }
});
