import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { DiscoveryDocument } from '../backend/src/shared/discoverability';

type Page = { url: string; hash: string; document?: DiscoveryDocument };
const manifest = JSON.parse(
  readFileSync(
    resolve(process.env.QUEUE_CONTENT_EXPORT_DIR ?? 'dist', '.well-known/arrivio-discovery.json'),
    'utf8',
  ),
) as { pages: Page[] };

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
          if (kind === 'organization')
            await expect(page.getByTestId('organization-profile')).toBeVisible();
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
            expect(nodes.join('')).not.toContain('remainingAttendeeCapacity');
            expect(nodes.join('')).not.toContain('https://schema.org/InStock');
          }
          if (kind === 'queue' && !javaScriptEnabled) {
            const payload = await page
              .locator(`script[id="__seo_data__:queue:${fixture!.document!.id}"]`)
              .textContent();
            const queue = JSON.parse(payload!);
            if (queue.mode === 'attendance') {
              await expect(page.getByTestId('series-dates')).toBeVisible();
              for (const event of queue.events ?? [])
                await expect(page.locator(`a[href="/${locale}/events/${event.id}"]`)).toBeVisible();
            }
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
