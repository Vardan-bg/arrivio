import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

test('creation scrolls from the page margin and accepts a manual address without coordinates', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    localStorage.setItem('attndio.auth-token', 'owner-fixture');
    localStorage.setItem('activeView', 'owner');
  });
  await page.route('**/api/**', (route) => route.fulfill({ json: {} }));
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        user: { id: 'owner', email: 'owner@attndio.test' },
        profile: { id: 'owner', is_queue_owner: true, is_operator: false, is_admin: false },
      },
    }),
  );
  await page.route('**/api/orgs', (route) =>
    route.fulfill({
      json: {
        org: {
          id: 'org',
          category: 'education',
          status: 'confirmed',
          name: 'Centre',
        },
      },
    }),
  );
  await page.route('**/rest/v1/languages?*', (route) =>
    route.fulfill({
      json: [
        {
          code: 'en',
          english_name: 'English',
          native_name: 'English',
          enabled: true,
          rtl: false,
          sort_order: 0,
        },
      ],
    }),
  );
  await page.route('**/locales/manifest.json*', (route) =>
    route.fulfill({ json: { languages: {} } }),
  );
  await page.route('**/api/geo/geocode', (route) =>
    route.fulfill({ status: 502, json: { error: 'geocode_failed' } }),
  );
  await page.route('**/api/queues', (route) =>
    route.fulfill({ status: 400, json: { error: 'test_stop_after_payload' } }),
  );
  const blocked: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) blocked.push(message.text());
  });
  await page.goto('/en/queues/create');
  await page.getByRole('radio', { name: /^Appointments/ }).click();
  const name = page.getByRole('textbox', { name: 'Queue name', exact: true });
  await name.fill('Manual address clinic');
  const scrollInfo = () =>
    name.evaluate((element) => {
      let parent = element.parentElement;
      while (parent && !['auto', 'scroll'].includes(getComputedStyle(parent).overflowY))
        parent = parent.parentElement;
      return parent
        ? {
            left: parent.getBoundingClientRect().left,
            right: parent.getBoundingClientRect().right,
            top: parent.scrollTop,
          }
        : null;
    });
  expect(await scrollInfo()).toMatchObject({ left: 0, right: 1280 });
  await page.mouse.move(1260, 400);
  await page.mouse.wheel(0, 600);
  await expect.poll(async () => (await scrollInfo())?.top ?? 0).toBeGreaterThan(100);
  await page.getByRole('textbox', { name: 'Address', exact: true }).fill('1 Main Street');
  await page.getByRole('button', { name: 'Select country', exact: true }).click();
  const search = page.getByRole('textbox', { name: 'Search by name or country code' });
  await search.fill('IS');
  expect((await search.boundingBox())!.width).toBeLessThan(480);
  await page.getByRole('button', { name: 'Iceland', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'City', exact: true })
    .fill('A village outside the city list');
  await page.getByRole('button', { name: 'Find coordinates', exact: true }).click();
  await expect(
    page.getByText('Could not locate this address. Check country, city and street.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Working hours', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  const submitted = page.waitForRequest(
    (request) => request.url().endsWith('/api/queues') && request.method() === 'POST',
  );
  await page.getByRole('button', { name: 'Create booking or event', exact: true }).click();
  expect((await submitted).postDataJSON()).toMatchObject({
    country_code: 'IS',
    city: 'A village outside the city list',
    address: '1 Main Street',
    latitude: null,
    longitude: null,
  });
  expect(blocked).toEqual([]);
  expect(await page.locator('link[href*="unpkg.com"]').count()).toBe(0);
  const gradientIds = await page
    .locator('linearGradient[id^="attndio-"]')
    .evaluateAll((nodes) => nodes.map((node) => node.id));
  expect(gradientIds.length).toBeGreaterThan(0);
  expect(new Set(gradientIds).size).toBe(gradientIds.length);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('attndio.cookie-consent', '2026-11-04:necessary');
    localStorage.setItem(
      '@attndio/manual_location',
      JSON.stringify({
        country: 'Armenia',
        countryCode: 'AM',
        city: 'Yerevan',
        latitude: 40.18,
        longitude: 44.51,
        source: 'manual',
        confirmed: true,
      }),
    );
  });
});
test('the public guide explains both workflows and the example performs no admission', async ({
  page,
}) => {
  let admissions = 0;
  await page.route('**/api/device-session/**', (route) => {
    admissions++;
    return route.abort();
  });
  await page.goto('/en/how-it-works');
  await expect(page.getByText('How attnd.io works', { exact: true }).first()).toBeVisible();
  await page.getByRole('radio', { name: 'Event registration', exact: true }).click();
  await expect(page.getByText(/Organizer: create a workshop date/)).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText(/Guest: open the shared event link/)).toBeVisible();
  expect(admissions).toBe(0);
});
test('a device pairs in its tab, leaves account auth alone and handles revocation', async ({
  page,
}) => {
  await page.route('**/api/device-pairings', (route) =>
    route.fulfill({
      json: {
        code: 'A1234B5678',
        pairingToken: 'b'.repeat(64),
        expiresAt: new Date(Date.now() + 600000).toISOString(),
      },
    }),
  );
  await page.route('**/api/device-pairings/exchange', (route) =>
    route.fulfill({
      json: {
        sessionToken: 'c'.repeat(64),
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
      },
    }),
  );
  let revoked = false;
  await page.route('**/api/device-session', (route) =>
    revoked
      ? route.fulfill({ status: 401, json: { error: 'device_expired' } })
      : route.fulfill({
          json: {
            scope: 'display',
            queueId: 'q',
            queueName: 'Clinic display',
            mode: 'booking',
            status: 'active',
            tickets: [{ ticket_number: 'A042', status: 'called' }],
          },
        }),
  );
  await page.goto('/en/device');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await page.getByRole('button', { name: 'Call display', exact: true }).click();
  await expect(page.getByText('A1234 B5678', { exact: true })).toBeVisible();
  await expect(page.getByText('A042', { exact: true })).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => sessionStorage.getItem('attndio.paired-device'))).toBe(
    'c'.repeat(64),
  );
  expect(await page.evaluate(() => localStorage.getItem('attndio.auth-token'))).toBeNull();
  await expect(page.getByRole('button', { name: 'Verify & check in' })).toHaveCount(0);
  revoked = true;
  await expect(page.getByText(/Device access or the pairing code has expired/)).toBeVisible({
    timeout: 12000,
  });
  expect(await page.evaluate(() => sessionStorage.getItem('attndio.paired-device'))).toBeNull();
});

test('the owner follows preparation into workplaces and explicitly approves the target purpose', async ({
  page,
}) => {
  const id = '00000000-0000-4000-8000-000000000001';
  const profile = {
    id: 'owner',
    email: 'owner@attndio.test',
    is_queue_owner: true,
    is_operator: true,
    is_admin: false,
    is_reviewer: false,
    first_name: 'Owner',
    last_name: null,
  };
  await page.addInitScript(() => {
    localStorage.setItem('attndio.auth-token', 'owner-fixture');
    localStorage.setItem('activeView', 'owner');
  });
  await page.route('**/api/**', (route) => route.fulfill({ json: {} }));
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { user: { id: 'owner', email: profile.email }, profile } }),
  );
  const launch = {
    queue: {
      id,
      name: 'Consultations',
      default_locale: 'en',
      translations: [{ locale: 'en', name: 'Consultations' }],
      mode: 'booking',
      status: 'paused',
      visibility: 'unlisted',
      working_hours: { mon: { start: '09:00', end: '17:00' } },
    },
    services: [],
    operators: [{ operator_id: 'owner', status: 'active' }],
    occurrences: [],
    publication: null,
    ownUserId: 'owner',
  };
  await page.route(`**/api/queues/${id}/launch`, (route) => route.fulfill({ json: launch }));
  await page.route(`**/api/queues/${id}/device-sessions`, (route) =>
    route.fulfill({ json: { sessions: [] } }),
  );
  let approval: unknown;
  await page.route(`**/api/queues/${id}/device-pairings`, (route) => {
    approval = route.request().postDataJSON();
    return route.fulfill({ json: { approved: true } });
  });
  await page.route(`**/en/owner/queues/${id}/launch`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: readFileSync(resolve('dist/app-shell.html'), 'utf8'),
    }),
  );
  await page.goto(`/en/owner/queues/${id}/launch`);
  await expect(page.getByText('Consultations', { exact: true })).toBeVisible();
  await expect(page.getByText(/To open bookings, assign at least one service/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open bookings', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Workplaces & devices', exact: true }).click();
  await page.getByRole('textbox', { name: 'Device pairing code', exact: true }).fill('A1234B5678');
  await page
    .getByRole('textbox', { name: 'Device name, for example Front desk tablet', exact: true })
    .fill('Entrance tablet');
  await page.getByRole('button', { name: 'Approve this device', exact: true }).click();
  await expect(
    page.getByText(/Approved. The target device will connect automatically/),
  ).toBeVisible();
  expect(approval).toEqual({ code: 'A1234B5678', name: 'Entrance tablet', scope: 'terminal' });
});
