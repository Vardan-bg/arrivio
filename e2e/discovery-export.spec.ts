import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { DiscoveryDocument } from '../backend/src/shared/discoverability';
import type { PublicEvent, PublicOrganization, PublicQueue } from '../src/lib/public/entities';

type Page = { url: string; hash: string; document?: DiscoveryDocument };
const manifest = JSON.parse(
  readFileSync(
    resolve(process.env.QUEUE_CONTENT_EXPORT_DIR ?? 'dist', '.well-known/attndio-discovery.json'),
    'utf8',
  ),
) as { pages: Page[] };

function payload<T>(path: string, key: string): T {
  const dist = process.env.QUEUE_CONTENT_EXPORT_DIR ?? 'dist';
  const html = readFileSync(resolve(dist, `${path.replace(/^\//, '')}.html`), 'utf8');
  const script = [...html.matchAll(/<script\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/script>/g)].find(
    (match) => match[1] === `__seo_data__:${key}`,
  );
  if (!script) throw new Error(`Missing public payload: ${path}`);
  return JSON.parse(script[2]) as T;
}

test('all exported services, events and organization offerings respect their public route type', () => {
  const dist = process.env.QUEUE_CONTENT_EXPORT_DIR ?? 'dist';
  for (const locale of ['en', 'es']) {
    for (const kind of ['queue', 'event', 'organization'] as const) {
      const segment = kind === 'queue' ? 'queues' : kind === 'event' ? 'events' : 'org';
      for (const file of readdirSync(resolve(dist, locale, segment)).filter((name) =>
        /^[\da-f-]{36}\.html$/.test(name),
      )) {
        const id = file.slice(0, -5);
        const entity = payload<PublicQueue | PublicEvent | PublicOrganization>(
          `/${locale}/${segment}/${id}`,
          `${kind}:${id}`,
        );
        if (kind === 'queue') expect(['booking', 'queue']).toContain((entity as PublicQueue).mode);
        if (kind === 'organization')
          for (const queue of (entity as PublicOrganization).queues ?? [])
            expect(['booking', 'queue']).toContain(queue.mode);
        if (kind === 'event') {
          const event = entity as PublicEvent;
          expect(event.queues?.mode).toBe('attendance');
          expect(existsSync(resolve(dist, locale, 'queues', `${event.queue_id}.html`))).toBe(false);
          expect(
            manifest.pages.some(
              (page) => new URL(page.url).pathname === `/${locale}/queues/${event.queue_id}`,
            ),
          ).toBe(false);
        }
      }
    }
  }
});

test('legacy attendance queue, book and watch addresses open a real event without a second view', async ({
  browser,
  baseURL,
  request,
}) => {
  const target = manifest.pages.find(
    (page) => page.document?.locale === 'en' && page.document.kind === 'event',
  )!;
  const event = payload<PublicEvent>(new URL(target.url).pathname, `event:${target.document!.id}`);
  for (const suffix of ['', '/book', '/watch']) {
    const path = `/en/queues/${event.queue_id}${suffix}`;
    const html = await (await request.get(path)).text();
    expect(html).toMatch(/name="robots" content="noindex,follow"/);
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    try {
      await page.goto(path);
      await expect(page).toHaveURL(/\/en\/events\/[\da-f-]{36}$/);
      await expect(page.getByTestId('attendance-page')).toBeVisible();
      await expect(page.getByTestId('series-dates')).toHaveCount(0);
      await expect(page.locator(`a[href^="/en/queues/"]`)).toHaveCount(0);
    } finally {
      await context.close();
    }
  }
});

test('Booking browses organizations and their services while Events lists dates directly', async ({
  page,
}) => {
  const categories = manifest.pages.filter((target) =>
    /^\/en\/browse\/[a-z-]+$/.test(new URL(target.url).pathname),
  );
  const feeds = categories.flatMap((target) => {
    const path = new URL(target.url).pathname;
    const category = path.split('/').at(-1)!;
    const html = readFileSync(
      resolve(process.env.QUEUE_CONTENT_EXPORT_DIR ?? 'dist', `${path.slice(1)}.html`),
      'utf8',
    );
    if (!html.includes(`id="__seo_data__:category:${category}:en"`)) return [];
    return [
      {
        path,
        feed: payload<{ orgs: { id: string }[]; events: { id: string }[] }>(
          path,
          `category:${category}:en`,
        ),
      },
    ];
  });
  const booking = feeds.find(({ feed }) => feed.orgs.length)!;
  const events = feeds.find(({ feed }) => feed.events.length)!;
  expect(booking).toBeTruthy();
  expect(events).toBeTruthy();
  await page.goto(booking.path);
  const organization = page.locator('a[href^="/en/org/"]').first();
  await expect(organization).toBeVisible();
  await organization.click();
  await expect(page.getByTestId('organization-profile')).toBeVisible();
  await expect(page.locator('a[href^="/en/events/"]')).toHaveCount(0);
  await page.goto(events.path);
  await page.getByRole('button', { name: 'Events', exact: true }).click();
  await expect(page.locator('a[href^="/en/events/"]').first()).toBeVisible();
  await expect(page.locator('a[href^="/en/org/"]')).toHaveCount(0);
});

test('manifest targets match actual exported bytes and robots retain private restrictions', async ({
  request,
}) => {
  for (const target of manifest.pages) {
    expect(new URL(target.url).pathname).not.toContain('/browse/org/');
    const response = await request.get(new URL(target.url).pathname);
    expect(response.status(), target.url).toBe(200);
    expect(
      createHash('sha256')
        .update(await response.body())
        .digest('hex'),
      target.url,
    ).toBe(target.hash);
  }
  const robots = await (await request.get('/robots.txt')).text();
  for (const agent of ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot']) {
    const group = robots.split(/\n\n/).find((group) => group.includes(`User-agent: ${agent}\n`));
    expect(group).toContain('Disallow: /en/verify');
    expect(group).toContain('Disallow: /en/discoverability');
  }
});

test('organization aliases redirect and never become exported, alternate or notified pages', async ({
  request,
}) => {
  const dist = process.env.QUEUE_CONTENT_EXPORT_DIR ?? 'dist';
  for (const target of manifest.pages.filter((page) => page.document?.kind === 'organization')) {
    const url = new URL(target.url);
    const alias = url.pathname.replace('/org/', '/browse/org/');
    expect(existsSync(resolve(dist, `${alias.slice(1)}.html`))).toBe(false);
    const response = await request.get(alias, { maxRedirects: 0 });
    expect(response.status()).toBe(301);
    expect(response.headers().location).toBe(url.pathname);
  }
  for (const code of ['en', 'es']) {
    const sitemap = await (await request.get(`/sitemaps/${code}.xml`)).text();
    expect(sitemap).not.toContain('/browse/org/');
    expect(sitemap).not.toMatch(/\/queues\/[^<]+\/(?:book|watch)/);
  }
  expect(await (await request.get('/llms.txt')).text()).not.toContain('/browse/org/');
});

for (const locale of ['en', 'es']) {
  for (const kind of ['organization', 'queue', 'event']) {
    for (const javaScriptEnabled of [false, true]) {
      test(`${locale} ${kind}: public facts/FAQ ${javaScriptEnabled ? 'after hydration' : 'without JavaScript'}`, async ({
        browser,
        baseURL,
      }) => {
        const fixture = manifest.pages.find(
          (page) =>
            page.document?.locale === locale &&
            page.document.kind === kind &&
            page.document.facts.some((fact) => fact.key === 'location'),
        );
        test.skip(!fixture, 'No eligible translated entity of this kind in local export data.');
        const context = await browser.newContext({ javaScriptEnabled, baseURL });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
          if (message.type() === 'error' && /hydrati|#418|#423/.test(message.text()))
            errors.push(message.text());
        });
        try {
          const response = await page.goto(new URL(fixture!.url).pathname);
          expect(response?.status()).toBe(200);
          await expect(page.locator('html')).toHaveAttribute('lang', locale);
          await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', fixture!.url);
          const questions = page.getByTestId('discovery-questions');
          if (kind === 'organization') {
            await expect(page.getByTestId('organization-profile')).toBeVisible();
            const brand = page.getByText('attnd.io', { exact: true });
            expect(
              await brand.evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize)),
            ).toBe(17);
            const name = page.getByTestId('organization-profile').getByRole('heading');
            expect(
              await name.evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize)),
            ).toBe(32);
          }
          await expect(questions).toBeVisible();
          await expect(questions).toHaveCount(1);
          if (kind === 'event')
            await expect(
              page.getByTestId('attendance-page').getByTestId('discovery-questions'),
            ).toBeVisible();
          const nodes = await page.locator('script[type="application/ld+json"]').allTextContents();
          const faqs = nodes
            .map((node) => JSON.parse(node))
            .filter((node) => node['@type'] === 'FAQPage');
          expect(faqs.length).toBeGreaterThan(0);
          for (const item of faqs.at(-1).mainEntity) {
            await expect(questions.getByText(item.name, { exact: true })).toBeVisible();
            await expect(
              questions.getByText(item.acceptedAnswer.text, { exact: true }),
            ).toBeVisible();
          }
          const embedded = await page
            .locator(`script[id="__seo_data__:discovery:${kind}:${fixture!.document!.id}"]`)
            .first()
            .textContent();
          expect(JSON.parse(embedded!)).toEqual(fixture!.document);
          if (kind === 'event') {
            await expect(page.locator(`a[href^="/${locale}/queues/"]`)).toHaveCount(0);
            expect(nodes.join('')).not.toContain('remainingAttendeeCapacity');
            expect(nodes.join('')).not.toContain('https://schema.org/InStock');
          }
          if (kind === 'queue' && !javaScriptEnabled) {
            const payload = await page
              .locator(`script[id="__seo_data__:queue:${fixture!.document!.id}"]`)
              .textContent();
            const queue = JSON.parse(payload!);
            expect(['booking', 'queue']).toContain(queue.mode);
          }
          if (javaScriptEnabled) {
            // Wait for interactive client content, then recheck the same FAQ.
            await page.waitForLoadState('networkidle');
            await expect(questions).toBeVisible();
            expect(errors).toEqual([]);
            if (locale === 'en' && kind === 'event') {
              await questions.scrollIntoViewIfNeeded();
              await page.screenshot({ path: '.tmp/geo-public-event-desktop.png', fullPage: true });
              await page.setViewportSize({ width: 390, height: 844 });
              await expect(questions).toBeVisible();
              await questions.scrollIntoViewIfNeeded();
              await page.screenshot({ path: '.tmp/geo-public-event-phone.png', fullPage: true });
            }
          }
        } finally {
          await context.close();
        }
      });
    }
  }
}
