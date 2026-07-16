import { expect, test } from '@playwright/test';

// Placeholder smoke test against the default Expo template screen.
// Replace with real assertions once the actual home screen (browse/auth) is built.
test('home screen loads', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.ok()).toBeTruthy();
  await expect(page.locator('body')).not.toBeEmpty();
});
