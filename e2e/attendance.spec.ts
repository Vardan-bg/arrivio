import { expect, test } from '@playwright/test';

const occurrenceId = process.env.ATTENDANCE_E2E_OCCURRENCE_ID;
const staffEmail = process.env.ATTENDANCE_E2E_STAFF_EMAIL;
const staffPassword = process.env.ATTENDANCE_E2E_STAFF_PASSWORD;
const apiUrl = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');

test.describe('attendance MVP', () => {
  test('guest can RSVP and receive check-in credentials', async ({ page }) => {
    test.skip(
      !occurrenceId,
      'Set ATTENDANCE_E2E_OCCURRENCE_ID after applying attendance migration.',
    );
    test.setTimeout(60_000);

    await page.goto(`/attendance/${occurrenceId}`);
    await expect(page.getByText('Reserve your place')).toBeVisible();
    await page.getByPlaceholder('First name').fill('E2E Guest');
    await page.getByPlaceholder('Email').fill(`attendance-e2e-${Date.now()}@arrivio.test`);
    await page.getByText('RSVP', { exact: true }).click();

    await expect(page.getByText('Registration confirmed')).toBeVisible();
    await expect(page.getByText('Recovery code', { exact: true })).toBeVisible();
  });

  test('guest can restore confirmation after reload', async ({ page, request }) => {
    test.skip(!occurrenceId, 'Set ATTENDANCE_E2E_OCCURRENCE_ID for recovery E2E.');
    const response = await request.post(
      `${apiUrl}/api/attendance/occurrences/${occurrenceId}/rsvp`,
      {
        data: {
          firstName: 'Recovery E2E Guest',
          email: `attendance-recovery-e2e-${Date.now()}@arrivio.test`,
          rsvpStatus: 'going',
        },
      },
    );
    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    const query = new URLSearchParams({
      registrationId: body.registration.id,
      manageToken: body.manageToken,
    });

    await page.goto(`/attendance/${occurrenceId}?${query.toString()}`);
    await expect(page.getByText('Registration confirmed')).toBeVisible();
    await expect(page.getByText('Recovery code', { exact: true })).toBeVisible();

    await request.post(`${apiUrl}/api/attendance/registrations/${body.registration.id}/cancel`, {
      data: { manageToken: body.manageToken },
    });
  });

  test('owner can open attendance staff console', async ({ page, request }) => {
    test.skip(
      !occurrenceId || !staffEmail || !staffPassword,
      'Set attendance occurrence and staff credentials for staff-console E2E.',
    );
    test.setTimeout(90_000);

    const occurrenceResponse = await request.get(
      `${apiUrl}/api/attendance/occurrences/${occurrenceId}`,
    );
    expect(occurrenceResponse.ok()).toBeTruthy();
    const occurrence = (await occurrenceResponse.json()).occurrence as { queueId: string };
    const guestEmail = `attendance-staff-e2e-${Date.now()}@arrivio.test`;
    const rsvpResponse = await request.post(
      `${apiUrl}/api/attendance/occurrences/${occurrenceId}/rsvp`,
      {
        data: { firstName: 'Staff E2E Guest', email: guestEmail, rsvpStatus: 'going' },
      },
    );
    expect(rsvpResponse.ok()).toBeTruthy();
    const rsvp = await rsvpResponse.json();

    await page.goto('/owner/sign-in');
    await page.getByRole('textbox', { name: 'Email' }).fill(staffEmail!);
    await page.getByRole('textbox', { name: 'Password' }).fill(staffPassword!);
    await page.getByText('Sign in', { exact: true }).last().click();
    await expect(page).toHaveURL(/\/owner\/?$/, { timeout: 30_000 });
    await page.goto(`/owner/queues/${occurrence.queueId}/attendance`);
    await expect(page.getByText('Attendance check-in')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/registered/)).toBeVisible();

    await request.post(`${apiUrl}/api/attendance/registrations/${rsvp.registration.id}/cancel`, {
      data: { manageToken: rsvp.manageToken },
    });
  });
});
