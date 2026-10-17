import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
  fixtureToken,
  auth,
} from './helpers';
import { sql } from '../src/db';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

/**
 * Live day-schedule snapshot for the booking delay forecast.
 *
 * Covers the privacy contract (anonymized fields only) and the query filters:
 * open bookings of the selected service, before the day's end, ordered by slot
 * then service order; terminal bookings and other services are excluded.
 */
describe('day schedule', () => {
  let ownerToken = '';
  let ownerId = '';
  let queueId = '';
  let assignmentId = '';
  let otherAssignmentId = '';

  const DAY = '2026-12-01';
  const slot = (hhmm: string) => `${DAY}T${hhmm}:00.000Z`;
  const before = '2026-12-02T00:00:00.000Z';

  beforeAll(async () => {
    await getApp();
    const owner = await createUser(`owner-schedule-${Date.now()}@arrivio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = fixtureToken(owner.email);
    const orgId = await createOrg(ownerToken, `org-schedule-${Date.now()}`);
    ids.orgIds.push(orgId);
    const queue = await createQueue(orgId, owner.id, { mode: 'booking', name: 'schedule' });
    queueId = queue.id;
    ids.queueIds.push(queueId);

    const defaults = await sql<{ id: string }[]>`
      select id from queue_assignments where queue_id = ${queueId} order by sort_order`;
    assignmentId = defaults[0].id;
    const extra = await sql<{ id: string }[]>`
      insert into queue_assignments (queue_id, name, scope, sort_order)
      values (${queueId}, 'Second', 'queue', 1) returning id`;
    otherAssignmentId = extra[0].id;

    await sql`
      insert into tickets
        (queue_id, user_id, assignment_id, status, position, slot_start, booking_time, service_start_time)
      values
        (${queueId}, ${owner.id}, ${assignmentId}, 'waiting', 1, ${slot('09:00')}, now(), null),
        (${queueId}, ${owner.id}, ${assignmentId}, 'waiting', 4, ${slot('09:00')}, now(), null),
        (${queueId}, ${owner.id}, ${assignmentId}, 'in_progress', 2, ${slot('09:20')}, now(), ${slot('09:25')}),
        (${queueId}, ${owner.id}, ${assignmentId}, 'completed', 3, ${slot('09:40')}, now(), ${slot('09:45')}),
        (${queueId}, ${owner.id}, ${assignmentId}, 'cancelled', 5, ${slot('10:00')}, now(), null),
        (${queueId}, ${owner.id}, ${otherAssignmentId}, 'waiting', 6, ${slot('10:20')}, now(), null),
        (${queueId}, ${owner.id}, null, 'waiting', 8, ${slot('10:40')}, now(), null),
        (${queueId}, ${owner.id}, ${assignmentId}, 'waiting', 9, ${before}, now(), null)`;
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('returns only the open bookings of the selected service before the day end', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: `/api/queues/${queueId}/day-schedule?assignmentId=${assignmentId}&before=${before}`,
      headers: auth(ownerToken),
    });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as {
      bookings: { slotStart: string; status: string; position: number | null; serviceStartTime: string | null }[];
    };
    expect(body.bookings.map((b) => [b.slotStart, b.status, b.position])).toEqual([
      [slot('09:00'), 'waiting', 1],
      [slot('09:00'), 'waiting', 4],
      [slot('09:20'), 'in_progress', 2],
    ]);
    expect(body.bookings[2].serviceStartTime).toBe(slot('09:25'));
  });

  it('exposes no customer-identifying fields', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: `/api/queues/${queueId}/day-schedule?assignmentId=${assignmentId}&before=${before}`,
      headers: auth(ownerToken),
    });
    const body = res.json() as { bookings: Record<string, unknown>[] };
    expect(Object.keys(body.bookings[0]).sort()).toEqual([
      'position',
      'serviceStartTime',
      'slotStart',
      'status',
    ]);
    expect(res.body).not.toContain(ownerId);
    expect(res.body).not.toContain('@arrivio.test');
  });

  it('returns the service-less pool when no assignment is given', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: `/api/queues/${queueId}/day-schedule?before=${before}`,
      headers: auth(ownerToken),
    });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as { bookings: { slotStart: string }[] };
    expect(body.bookings.map((b) => b.slotStart)).toEqual([slot('10:40')]);
  });

  it('requires a signed-in caller', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: `/api/queues/${queueId}/day-schedule?before=${before}`,
    });
    expect(res.statusCode).toBe(401);
  });

  it('rejects an invalid before', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: `/api/queues/${queueId}/day-schedule?before=not-a-date`,
      headers: auth(ownerToken),
    });
    expect(res.statusCode).toBe(400);
  });
});
