import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
  fixtureToken,
} from './helpers';

const runIntegration = process.env.ATTENDANCE_INTEGRATION === '1';
const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

async function freshUser(
  prefix: string,
  isOwner = false,
): Promise<{ id: string; token: string; email: string }> {
  const email = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@arrivio.test`;
  const user = await createUser(email, { isOwner });
  ids.userIds.push(user.id);
  return { id: user.id, token: fixtureToken(email), email };
}

describe.skipIf(!runIntegration)('attendance integration', () => {
  let owner: { id: string; token: string; email: string };
  let attendee: { id: string; token: string; email: string };
  let outsider: { id: string; token: string; email: string };
  let queueId = '';
  let occurrenceId = '';
  let firstRegistrationId = '';
  let firstQrSecret = '';

  beforeAll(async () => {
    await getApp();
    owner = await freshUser('attendance-owner', true);
    attendee = await freshUser('attendance-user');
    outsider = await freshUser('attendance-outsider');
    const orgId = await createOrg(owner.token, `attendance-org-${Date.now()}`);
    ids.orgIds.push(orgId);
    queueId = (
      await createQueue(orgId, owner.id, {
        mode: 'attendance',
        name: 'attendance-mvp',
        capacity: 1,
      })
    ).id;
    ids.queueIds.push(queueId);

    const app = await getApp();
    const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + 2 * 60 * 60 * 1000);
    const occurrence = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queueId}/occurrences`,
      headers: auth(owner.token),
      payload: { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), capacity: 1 },
    });
    expect(occurrence.statusCode).toBe(200);
    occurrenceId = (occurrence.json() as { occurrence: { id: string } }).occurrence.id;
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('creates authenticated RSVP and puts next guest on waitlist', async () => {
    const app = await getApp();
    const first = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/rsvp`,
      headers: auth(attendee.token),
      payload: { rsvpStatus: 'going' },
    });
    expect(first.statusCode).toBe(200);
    const firstBody = first.json() as {
      registration: { id: string; rsvpStatus: string };
      occurrence: { queueName: string; organizationName: string };
      qrData: string;
    };
    firstRegistrationId = firstBody.registration.id;
    firstQrSecret = firstBody.qrData.split('/').pop()!;
    expect(firstBody.registration.rsvpStatus).toBe('going');
    // The RSVP response occurrence carries the entity text (regression: it used
    // to select the dropped canonical columns and came back empty).
    expect(firstBody.occurrence.queueName).toBe('attendance-mvp');
    expect(firstBody.occurrence.organizationName).toContain('attendance-org-');

    const restoredAuthenticated = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${occurrenceId}/my-registration`,
      headers: auth(attendee.token),
    });
    expect(restoredAuthenticated.statusCode).toBe(200);
    const restoredAuthenticatedBody = restoredAuthenticated.json() as {
      qrData?: string;
      recoveryCode?: string;
    };
    expect(restoredAuthenticatedBody.qrData).toContain(`arrivio://attendance/${occurrenceId}/`);
    expect(restoredAuthenticatedBody.recoveryCode).toMatch(/^[A-Z2-9]{8}$/);

    const second = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/rsvp`,
      payload: {
        firstName: 'Guest',
        email: `guest-${Date.now()}@arrivio.test`,
        rsvpStatus: 'going',
      },
    });
    expect(second.statusCode).toBe(200);
    const secondBody = second.json() as {
      registration: { id: string; rsvpStatus: string };
      manageToken: string;
    };
    expect(secondBody.registration.rsvpStatus).toBe('waitlisted');

    const restoredGuest = await app.inject({
      method: 'GET',
      url: `/api/attendance/registrations/${secondBody.registration.id}?manageToken=${encodeURIComponent(secondBody.manageToken)}`,
    });
    expect(restoredGuest.statusCode).toBe(200);
    const restoredGuestBody = restoredGuest.json() as { qrData?: string; recoveryCode?: string };
    expect(restoredGuestBody.qrData).toContain(`arrivio://attendance/${occurrenceId}/`);
    expect(restoredGuestBody.recoveryCode).toMatch(/^[A-Z2-9]{8}$/);
  });

  it('protects roster and check-in, then returns duplicate on retry', async () => {
    const app = await getApp();
    const forbidden = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${occurrenceId}/roster`,
      headers: auth(outsider.token),
    });
    expect(forbidden.statusCode).toBe(403);

    const checkedIn = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/check-in`,
      headers: auth(owner.token),
      payload: { qrSecret: firstQrSecret, operationId: `attendance-test-${Date.now()}` },
    });
    expect(checkedIn.statusCode).toBe(200);
    expect((checkedIn.json() as { duplicate: boolean }).duplicate).toBe(false);

    const retry = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/check-in`,
      headers: auth(owner.token),
      payload: {
        qrSecret: firstQrSecret,
        operationId: (checkedIn.json() as { operationId: string }).operationId,
      },
    });
    expect(retry.statusCode).toBe(200);
    expect((retry.json() as { duplicate: boolean }).duplicate).toBe(true);

    const roster = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${occurrenceId}/roster`,
      headers: auth(owner.token),
    });
    expect(roster.statusCode).toBe(200);
    expect((roster.json() as { counts: { checkedIn: number } }).counts.checkedIn).toBe(1);

    const undo = await app.inject({
      method: 'POST',
      url: `/api/attendance/registrations/${firstRegistrationId}/undo-check-in`,
      headers: auth(owner.token),
      payload: { reason: 'integration test' },
    });
    expect(undo.statusCode).toBe(200);
  });

  it('promotes waitlisted registration after cancellation', async () => {
    const app = await getApp();
    const roster = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${occurrenceId}/roster`,
      headers: auth(owner.token),
    });
    const registrations = (
      roster.json() as { registrations: Array<{ id: string; rsvpStatus: string }> }
    ).registrations;
    const waitlisted = registrations.find((entry) => entry.rsvpStatus === 'waitlisted');
    expect(waitlisted).toBeDefined();

    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/attendance/registrations/${firstRegistrationId}/cancel`,
      headers: auth(attendee.token),
    });
    expect(cancelled.statusCode).toBe(200);
    expect((cancelled.json() as { promoted: { id: string } | null }).promoted?.id).toBe(
      waitlisted!.id,
    );
  });
});
