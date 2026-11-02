import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Staff web E2E against the seeded local stack (O18/N1):
//   - operator: call -> start -> complete a booking
//   - operator: Call Next on a checked-in walk-in
//   - monitor: verify a walk-in code on the keypad
//   - admin: a customer cannot open the platform dashboard
//
// Requires the backend on :3000 and the local seed
// (`npm --prefix backend run seed:local`). Accounts are the documented
// `@seed.arrivio.test` fixtures; all use `testpass123`.

const API = (process.env.EXPO_PUBLIC_API_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const PASSWORD = 'testpass123';

const CUSTOMER = 'customer-alice@seed.arrivio.test';
const OPERATOR = 'op-north@seed.arrivio.test';
const WALKIN_OPERATOR = 'operations-alex@seed.arrivio.test';
const ADMIN = 'admin@seed.arrivio.test';

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function login(request: APIRequestContext, email: string): Promise<string> {
  const response = await request.post(`${API}/api/auth/login`, {
    data: { email, password: PASSWORD },
  });
  if (!response.ok())
    throw new Error(`Login failed for ${email}: ${response.status()} ${await response.text()}`);
  return (await response.json()).token as string;
}

async function signIn(page: Page, path: string, email: string) {
  await page.goto(path);
  const emailInput = page.getByRole('textbox', { name: 'Email' });
  const passwordInput = page.getByRole('textbox', { name: 'Password' });
  await emailInput.waitFor({ state: 'visible', timeout: 60_000 });
  // Let the client form finish hydrating: filling before the first render
  // commit lets React reset the controlled input.
  await page.waitForTimeout(1_000);
  await emailInput.fill(email);
  await passwordInput.fill(PASSWORD);
  await expect(emailInput).toHaveValue(email);
  await expect(passwordInput).toHaveValue(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function queueIdFromOrg(page: Page, queueName: string): Promise<string> {
  await page.goto('/en/browse/healthcare');
  await page.getByRole('link', { name: 'Aurora Medical Clinic' }).click();
  await page.getByRole('link', { name: queueName }).first().click();
  await page.waitForURL(/\/queues\/[0-9a-f-]{36}/);
  const match = /\/queues\/([0-9a-f-]{36})/.exec(page.url());
  if (!match) throw new Error(`Could not read queue id from ${page.url()}`);
  return match[1];
}

async function ensureShift(page: Page) {
  // The shift control loads independently; wait for its resolved state before
  // deciding whether a start is needed.
  await expect(page.getByText(/Off shift|On shift/)).toBeVisible({ timeout: 15_000 });
  const start = page.getByRole('button', { name: 'Start shift' });
  if (await start.isVisible()) {
    await start.click();
    await expect(page.getByText(/On shift/)).toBeVisible({ timeout: 15_000 });
  }
}

async function endShift(page: Page) {
  const button = page.getByRole('button', { name: 'End shift' });
  if (await button.isVisible().catch(() => false)) await button.click();
}

test.describe('staff web flows', () => {
  test.describe.configure({ mode: 'serial' });
  test.use({ actionTimeout: 15_000 });

  test.beforeEach(async ({ page }) => {
    // A fresh browser context shows the first-visit region prompt, which can
    // intercept clicks on every later screen. The IP suggestion arrives
    // asynchronously, so wait for it before deciding.
    await page.goto('/en');
    const useRegion = page.getByRole('button', { name: 'Use this region' });
    await useRegion.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
    if (await useRegion.isVisible()) {
      await useRegion.click();
      await expect(page.getByTestId('region-confirmation')).toBeHidden();
    }
  });

  test('operator calls, starts and completes a booking', async ({ page, request }) => {
    test.setTimeout(120_000);
    const customerToken = await login(request, CUSTOMER);
    const queueId = await queueIdFromOrg(page, 'Vaccination & Check-up Booking');

    const slotStart = new Date();
    slotStart.setHours(23, 45, 0, 0);
    test.skip(slotStart <= new Date(), 'Run before 23:45 local so today’s slot is in the future');
    const slotEnd = new Date(slotStart.getTime() + 15 * 60_000);

    const booking = await request.post(`${API}/api/tickets/book`, {
      headers: auth(customerToken),
      data: { queueId, slotStart: slotStart.toISOString(), slotEnd: slotEnd.toISOString() },
    });
    const bookingText = await booking.text();
    expect(booking.ok(), `Booking failed: ${booking.status()} ${bookingText}`).toBeTruthy();
    const ticket = JSON.parse(bookingText).ticket as { id: string; ticket_number: string };

    try {
      await signIn(page, '/en/operator/sign-in', OPERATOR);
      await expect(page).toHaveURL(/\/operator\/?$/);
      await page.getByText('Vaccination & Check-up Booking').first().click();
      await expect(page).toHaveURL(new RegExp(`/operator/queues/${queueId}`));
      await ensureShift(page);

      await expect(page.getByText(ticket.ticket_number)).toBeVisible();
      const waitingCard = page
        .locator('div')
        .filter({ hasText: ticket.ticket_number })
        .filter({ has: page.getByText('Call', { exact: true }) })
        .last();
      await waitingCard.getByText('Call', { exact: true }).click();

      const calledCard = page
        .locator('div')
        .filter({ hasText: ticket.ticket_number })
        .filter({ has: page.getByText('Start', { exact: true }) })
        .last();
      await expect(calledCard).toBeVisible();
      await calledCard.getByText('Start', { exact: true }).click();

      const progressCard = page
        .locator('div')
        .filter({ hasText: ticket.ticket_number })
        .filter({ has: page.getByText('Complete', { exact: true }) })
        .last();
      await expect(progressCard).toBeVisible();
      await progressCard.getByText('Complete', { exact: true }).click();
      await expect(page.getByText(ticket.ticket_number)).toHaveCount(0);
      await endShift(page);
    } finally {
      const cancel = await request.post(`${API}/api/tickets/${ticket.id}/cancel`, {
        headers: auth(customerToken),
      });
      // The UI already completed it; cancelling a terminal ticket is refused.
      expect([200, 400, 409]).toContain(cancel.status());
    }
  });

  test('operator serves a checked-in walk-in with Call Next', async ({ page, request }) => {
    test.setTimeout(120_000);
    const operatorToken = await login(request, WALKIN_OPERATOR);

    await signIn(page, '/en/operator/sign-in', WALKIN_OPERATOR);
    await expect(page).toHaveURL(/\/operator\/?$/);
    await page.getByText('Operations Demo — populated today').first().click();
    await page.waitForURL(/\/operator\/queues\/[0-9a-f-]{36}/);
    const queueId = /\/operator\/queues\/([0-9a-f-]{36})/.exec(page.url())?.[1];
    if (!queueId) throw new Error(`Could not read queue id from ${page.url()}`);

    const walkin = await request.post(`${API}/api/tickets/walkin`, {
      headers: auth(operatorToken),
      data: { queueId },
    });
    const walkinText = await walkin.text();
    expect(
      walkin.ok(),
      `Walk-in registration failed: ${walkin.status()} ${walkinText}`,
    ).toBeTruthy();
    const ticket = JSON.parse(walkinText).ticket as { id: string; ticket_number: string };

    try {
      await page.reload();
      await ensureShift(page);
      await expect(page.getByText(ticket.ticket_number)).toBeVisible();
      await page.getByText('Call Next').click();

      const calledCard = page
        .locator('div')
        .filter({ hasText: ticket.ticket_number })
        .filter({ has: page.getByText('Start', { exact: true }) })
        .last();
      await expect(calledCard).toBeVisible();
      await calledCard.getByText('Start', { exact: true }).click();

      const progressCard = page
        .locator('div')
        .filter({ hasText: ticket.ticket_number })
        .filter({ has: page.getByText('Complete', { exact: true }) })
        .last();
      await expect(progressCard).toBeVisible();
      await progressCard.getByText('Complete', { exact: true }).click();
      await expect(page.getByText(ticket.ticket_number)).toHaveCount(0);
    } finally {
      const cancel = await request.post(`${API}/api/tickets/${ticket.id}/cancel`, {
        headers: auth(operatorToken),
      });
      expect([200, 400, 409]).toContain(cancel.status());
    }
  });

  test('monitor verifies a walk-in code on the keypad', async ({ page, request }) => {
    test.setTimeout(120_000);
    const queueId = await queueIdFromOrg(page, 'Walk-in Triage');
    const monitorEmail = `qm-${queueId.slice(0, 8)}@arrivio.app`;
    const monitorToken = await login(request, monitorEmail);

    const walkin = await request.post(`${API}/api/tickets/walkin`, {
      headers: auth(monitorToken),
      data: { queueId },
    });
    const walkinText = await walkin.text();
    expect(
      walkin.ok(),
      `Walk-in registration failed: ${walkin.status()} ${walkinText}`,
    ).toBeTruthy();
    const ticket = JSON.parse(walkinText).ticket as {
      id: string;
      ticket_number: string;
      confirmation_code: string;
    };

    try {
      await signIn(page, `/en/monitor/${queueId}/sign-in`, monitorEmail);
      await expect(page).toHaveURL(new RegExp(`/monitor/${queueId}`));
      for (const digit of ticket.confirmation_code) {
        await page.getByText(digit, { exact: true }).last().click();
      }
      await page.getByRole('button', { name: 'Verify' }).click();
      await expect(page.getByText('Ticket verified')).toBeVisible();
      await expect(page.getByText(ticket.ticket_number)).toBeVisible();
    } finally {
      const cancel = await request.post(`${API}/api/tickets/${ticket.id}/cancel`, {
        headers: auth(monitorToken),
      });
      expect([200, 400, 409]).toContain(cancel.status());
    }
  });

  test('customer cannot open the platform dashboard', async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, '/en/sign-in', CUSTOMER);
    await page.waitForURL((url) => !url.pathname.includes('/sign-in'), { timeout: 30_000 });

    await page.goto('/en/admin');
    await page.waitForURL((url) => !url.pathname.includes('/admin'), { timeout: 15_000 });
    await expect(page.getByText('Platform dashboard')).toHaveCount(0);
  });

  test('admin opens the platform dashboard', async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, '/en/sign-in', ADMIN);
    await page.waitForURL((url) => !url.pathname.includes('/sign-in'), { timeout: 30_000 });

    await page.goto('/en/admin');
    await expect(page.getByText('Platform dashboard').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Active queues').first()).toBeVisible();
  });
});
