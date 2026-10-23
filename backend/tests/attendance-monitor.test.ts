import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../src/db';
import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
} from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('attendance entrance monitor access', () => {
  let monitor: Awaited<ReturnType<typeof createUser>>;
  let otherMonitor: Awaited<ReturnType<typeof createUser>>;
  let occurrenceId: string;

  beforeAll(async () => {
    const owner = await createUser(`attendance-monitor-owner-${Date.now()}@attndio.test`, {
      isOwner: true,
    });
    ids.userIds.push(owner.id);
    const orgId = await createOrg(owner.token, 'Monitor admission regression');
    ids.orgIds.push(orgId);
    const queue = await createQueue(orgId, owner.id, { name: 'Conference', mode: 'attendance' });
    const otherQueue = await createQueue(orgId, owner.id, {
      name: 'Other event',
      mode: 'attendance',
    });
    ids.queueIds.push(queue.id, otherQueue.id);
    monitor = await createUser(`qm-${queue.id.slice(0, 8)}@attnd.io`);
    otherMonitor = await createUser(`qm-${otherQueue.id.slice(0, 8)}@attnd.io`);
    ids.userIds.push(monitor.id, otherMonitor.id);
    await sql`insert into queue_monitors (queue_id, email) values
      (${queue.id}, ${monitor.email}), (${otherQueue.id}, ${otherMonitor.email})`;
    const app = await getApp();
    const response = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queue.id}/occurrences`,
      headers: auth(owner.token),
      payload: {
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        endsAt: new Date(Date.now() + 90_000_000).toISOString(),
        capacity: 3,
      },
    });
    expect(response.statusCode, response.body).toBe(200);
    occurrenceId = response.json().occurrence.id;
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it.each(['qr', 'recovery'])(
    'admits a guest through the bound monitor using %s and retains their name for badges',
    async (method) => {
      const app = await getApp();
      const response = await app.inject({
        method: 'POST',
        url: `/api/attendance/occurrences/${occurrenceId}/rsvp`,
        payload: {
          firstName: 'Alice',
          lastName: 'Morgan',
          email: `attendance-monitor-${method}-${Date.now()}@attndio.test`,
          rsvpStatus: 'going',
        },
      });
      expect(response.statusCode, response.body).toBe(200);
      const pass = response.json();
      const payload =
        method === 'qr'
          ? { qrSecret: pass.qrData.split('/').at(-1) }
          : { recoveryCode: pass.recoveryCode };
      const checkedIn = await app.inject({
        method: 'POST',
        url: `/api/attendance/occurrences/${occurrenceId}/check-in`,
        headers: auth(monitor.token),
        payload,
      });
      expect(checkedIn.statusCode, checkedIn.body).toBe(200);
      expect(checkedIn.json()).toMatchObject({
        attendeeName: 'Alice Morgan',
        duplicate: false,
        registration: {
          id: pass.registration.id,
          guestName: 'Alice Morgan',
          attendanceStatus: 'checked_in',
        },
      });
      const duplicate = await app.inject({
        method: 'POST',
        url: `/api/attendance/occurrences/${occurrenceId}/check-in`,
        headers: auth(monitor.token),
        payload,
      });
      expect(duplicate.statusCode, duplicate.body).toBe(200);
      expect(duplicate.json().duplicate).toBe(true);
      const roster = await app.inject({
        method: 'GET',
        url: `/api/attendance/occurrences/${occurrenceId}/roster`,
        headers: auth(monitor.token),
      });
      expect(roster.statusCode, roster.body).toBe(200);
      expect(roster.json().registrations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: pass.registration.id, guestName: 'Alice Morgan' }),
        ]),
      );
    },
  );

  it('returns an account holder name on admission without needing a roster lookup', async () => {
    const attendee = await createUser(`monitor-account-${Date.now()}@attndio.test`);
    ids.userIds.push(attendee.id);
    await sql`update profiles set first_name='Robin', last_name='Taylor' where id=${attendee.id}`;
    const app = await getApp();
    const pass = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/rsvp`,
      headers: auth(attendee.token),
      payload: { rsvpStatus: 'going' },
    });
    expect(pass.statusCode, pass.body).toBe(200);
    const response = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/check-in`,
      headers: auth(monitor.token),
      payload: { recoveryCode: pass.json().recoveryCode },
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({ attendeeName: 'Robin Taylor', duplicate: false });
    const repeated = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/check-in`,
      headers: auth(monitor.token),
      payload: { recoveryCode: pass.json().recoveryCode, operationId: response.json().operationId },
    });
    expect(repeated.json()).toMatchObject({ attendeeName: 'Robin Taylor', duplicate: true });
  });

  it('refuses roster and admission access from another event monitor', async () => {
    const app = await getApp();
    const roster = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${occurrenceId}/roster`,
      headers: auth(otherMonitor.token),
    });
    expect(roster.statusCode).toBe(403);
    const checkIn = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/check-in`,
      headers: auth(otherMonitor.token),
      payload: { recoveryCode: 'invalid' },
    });
    expect(checkIn.statusCode).toBe(403);
  });
});
