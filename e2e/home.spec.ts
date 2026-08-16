import { expect, test } from '@playwright/test';

// Smoke e2e against the running stack (Expo web + backend on :3000).
// Requires: `npm run web` (config webserver), backend running with
// test user credentials (see AGENTS.md: tester.vasya.pupkin@gmail.com).

test('sign-in round-trip', async ({ page }) => {
  test.setTimeout(120_000);

  await page.goto('/');
  const email = page.getByRole('textbox', { name: 'Email' });
  await email.waitFor({ state: 'visible', timeout: 60_000 });
  await expect(page).toHaveURL(/\/sign-in/);

  await email.fill('tester.vasya.pupkin@gmail.com');
  await page.getByRole('textbox', { name: 'Password' }).fill('testpass123');
  await page.locator('div').filter({ hasText: /^Sign in$/ }).nth(1).click();

  await expect(page).toHaveURL(/\/user/, { timeout: 30_000 });

  await page.getByText('Sign out', { exact: true }).first().click();
  await expect(page).toHaveURL(/\/sign-in/);
});