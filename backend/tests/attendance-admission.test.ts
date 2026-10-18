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

describe('attendance admission capacity and audit', () => {
  let owner: Awaited<ReturnType<typeof createUser>>;
  let attendee: Awaited<ReturnType<typeof createUser>>;
  let occurrenceId: string;

  beforeAll(async () => {
    owner = await createUser(`admission-owner-${Date.now()}@arrivio.test`, { isOwner: true });
    attendee = await createUser(`admission-guest-${Date.now()}@arrivio.test`);
    ids.userIds.push(owner.id, attendee.id);
    const orgId = await createOrg(owner.token, 'Admission regression');
    ids.orgIds.push(orgId);
    const queue = await createQueue(orgId, owner.id, { mode: 'attendance', name: 'Admission' });
    ids.queueIds.push(queue.id);
    const app = await getApp();
    const response = await app.inject({
      method: 'POST',
      url: `/api/attendance/queues/${queue.id}/occurrences`,
      headers: auth(owner.token),
      payload: {
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        endsAt: new Date(Date.now() + 90_000_000).toISOString(),
        capacity: 1,
      },
    });
    expect(response.statusCode, response.body).toBe(200);
    occurrenceId = response.json().occurrence.id;
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('rejects maybe QR/manual admission until a place is confirmed, then admits exactly once', async () => {
    const app = await getApp();
    const requestRsvp = (status: string) =>
      app.inject({
        method: 'POST',
        url: `/api/attendance/occurrences/${occurrenceId}/rsvp`,
        headers: auth(attendee.token),
        payload: { rsvpStatus: status },
      });
    const maybe = await requestRsvp('maybe');
    expect(maybe.statusCode, maybe.body).toBe(200);
    const registrationId = maybe.json().registration.id as string;
    const scan = (payload: Record<string, string>) =>
      app.inject({
        method: 'POST',
        url: `/api/attendance/occurrences/${occurrenceId}/check-in`,
        headers: auth(owner.token),
        payload,
      });
    const attempts: Record<string, string>[] = [
      { qrSecret: maybe.json().qrData.split('/').pop() },
      { registrationId },
    ];
    for (const payload of attempts) {
      const result = await scan(payload);
      expect(result.statusCode, result.body).toBe(409);
      expect(result.json().code).toBe('invalid_state');
    }
    const [before] = await sql<{ count: number }[]>`
      select count(*)::int as count from attendance_checkin_events where occurrence_id = ${occurrenceId}`;
    expect(before.count).toBe(0);
    const going = await requestRsvp('going');
    expect(going.json().registration.rsvpStatus).toBe('going');
    const payload = {
      qrSecret: going.json().qrData.split('/').pop(),
      operationId: `admission-${Date.now()}`,
    };
    const results = await Promise.all([scan(payload), scan(payload)]);
    expect(results.map((r) => r.statusCode)).toEqual([200, 200]);
    expect(results.map((r) => r.json().duplicate).sort()).toEqual([false, true]);
    const [after] = await sql<{ count: number }[]>`
      select count(*)::int as count from attendance_checkin_events where occurrence_id = ${occurrenceId}`;
    expect(after.count).toBe(1);
  });
});
