import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The exported payload is the fixture: no test-only database writes or hardcoded IDs.
function exportedQueue() {
  const dir = resolve(process.env.QUEUE_CONTENT_EXPORT_DIR ?? 'dist', 'en', 'queues');
  for (const file of readdirSync(dir).filter((file) => file.endsWith('.html'))) {
    const html = readFileSync(resolve(dir, file), 'utf8');
    const match = html.match(
      /<script[^>]*id="__seo_data__:queue:([^"]+)"[^>]*>([\s\S]*?)<\/script>/,
    );
    if (!match) continue;
    const queue = JSON.parse(match[2]) as {
      mode: string;
      default_locale: string;
      queue_translations: { locale: string; description: string | null }[];
      working_hours: Record<string, { enabled: boolean; start: string; end: string }> | null;
    };
    const description =
      queue.queue_translations.find((t) => t.locale === 'en')?.description ??
      queue.queue_translations.find((t) => t.locale === queue.default_locale)?.description;
    const hours = Object.entries(queue.working_hours ?? {}).filter(
      ([day, h]) => ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].includes(day) && h?.enabled,
    );
    if (queue.mode !== 'attendance' && description && hours.length)
      return { id: match[1], description, hours };
  }
  throw new Error(
    'Export needs an English public queue with a description and enabled weekly hours.',
  );
}

test('queue description and hours survive real exported HTML hydration', async ({
  browser,
  baseURL,
}) => {
  const fixture = exportedQueue();
  const path = `/en/queues/${fixture.id}`;
  const weekday: Record<string, string> = {
    mon: 'Mon',
    tue: 'Tue',
    wed: 'Wed',
    thu: 'Thu',
    fri: 'Fri',
    sat: 'Sat',
    sun: 'Sun',
  };
  for (const javaScriptEnabled of [false, true]) {
    const context = await browser.newContext({ javaScriptEnabled, baseURL });
    const page = await context.newPage();
    const hydrationErrors: string[] = [];
    page.on('pageerror', (error) => hydrationErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error' && /hydrati|#418|#423/.test(message.text()))
        hydrationErrors.push(message.text());
    });
    try {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.getByText(fixture.description, { exact: true })).toBeVisible();
      for (const [day, hours] of fixture.hours) {
        await expect(
          page.getByText(`${weekday[day]}: ${hours.start} – ${hours.end}`, { exact: true }),
        ).toBeVisible();
      }
      if (javaScriptEnabled) {
        // The action exists only after live queue data replaces the SSG branch.
        await expect(page.getByText('Book now', { exact: true })).toBeVisible();
        await expect(page.getByText(fixture.description, { exact: true })).toBeVisible();
        await expect(page.getByText('Working hours', { exact: true })).toBeVisible();
      }
      expect(hydrationErrors).toEqual([]);
    } finally {
      await context.close();
    }
  }
});
