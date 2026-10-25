import { expect, test } from '@playwright/test';

// Local admin preview smoke. Uses the documented local-only test persona and
// performs no domain writes, attendee sends or Crisp messages.
test('admin can use reviewed guides, stop the assistant and request human support', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/en/admin/support-bot');
  await page.getByPlaceholder('Email', { exact: true }).waitFor({ timeout: 90_000 });
  await page
    .getByPlaceholder('Email', { exact: true })
    .fill(process.env.SUPPORT_BOT_E2E_EMAIL ?? 'tester.vasya.pupkin@gmail.com');
  await page
    .getByPlaceholder('Password', { exact: true })
    .fill(process.env.SUPPORT_BOT_E2E_PASSWORD ?? 'testpass123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await expect(page).toHaveURL(/\/en\/admin\/support-bot$/, { timeout: 30_000 });
  await expect(page.getByText('Support assistant preview', { exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: 'Attendance / Check-in', exact: true }).click();
  await page
    .getByRole('button', { name: 'Design and publish an attendance RSVP page', exact: true })
    .click();
  await expect(
    page.getByText('Saving a draft does not publish it.', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Open owner dashboard', exact: true }),
  ).toHaveAttribute('href', '/en/owner');
  await page.screenshot({ path: '.tmp/support-bot-working-web.png', fullPage: true });
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('stop');
  await page.getByRole('button', { name: 'Send question', exact: true }).click();
  await expect(
    page.getByText(
      'The assistant is paused. It will reply again only if you start a new conversation.',
      { exact: true },
    ),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Scheduled Booking', exact: true }).click();
  await expect(question).toHaveAttribute('readonly', '');
  await page.getByRole('button', { name: 'New conversation', exact: true }).click();
  await page.getByRole('button', { name: 'Attendance / Check-in', exact: true }).click();
  await question.fill('How do I publish an attendance page?');
  await page.getByRole('button', { name: 'Send question', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Finding the right guide…' })).toHaveCount(0, {
    timeout: 20_000,
  });
  // Provider outages are an expected degradation: a suggested topic remains usable.
  const topic = page.getByRole('button', {
    name: 'Design and publish an attendance RSVP page',
    exact: true,
  });
  if (await topic.count()) await topic.first().click();
  await expect(
    page.getByText('Saving a draft does not publish it.', { exact: true }),
  ).toBeVisible();
  await question.fill('Please refund my payment');
  await page.getByRole('button', { name: 'Send question', exact: true }).click();
  await expect(
    page.getByText(/I don’t have enough product information to answer that confidently yet/),
  ).toBeVisible();
  await question.fill('I want a human');
  await page.getByRole('button', { name: 'Send question', exact: true }).click();
  await expect(
    page.getByText(/This preview has not transferred the conversation or notified an agent/),
  ).toBeVisible();
  await expect(question).toHaveAttribute('readonly', '');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
});
