import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { cleanupFixture, closeApp, createOrg, createQueue, createUser, getApp, login, auth } from './helpers';
import { sql } from '../src/db';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

/**
 * J2 — wait-time forecast.
 *
 * The lib buckets historical tickets by (weekday, hour) in the queue's own
 * timezone and returns the expected wait for someone joining now plus the best
 * upcoming windows. Tests insert completed tickets directly (there is no route
 * that fabricates history) and read the public endpoint with and without a
 * consumer subscription.
 */
describe('queue forecast (J2)', () => {
  let ownerToken = '';
  let ownerId = '';
  let queueId = '';

  beforeAll(async () => {
    await getApp();
    const owner = await createUser(`owner-forecast-${Date.now()}@arrivio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = await login(owner.email);
    const orgId = await createOrg(ownerToken, `org-forecast-${Date.now()}`);
    ids.orgIds.push(orgId);
    const queue = await createQueue(orgId, owner.id, { mode: 'queue', name: 'forecast' });
    queueId = queue.id;
    ids.queueIds.push(queueId);

    // A reliable pattern: 09:00 local is slow (~40 min), 11:00 local is fast
    // (5 min). Enough samples per bucket (MIN_SAMPLES = 3) to be surfaced.
    // Dates are pinned to a fixed weekday/time in UTC, and the queue timezone
    // is UTC, so bucket labels are deterministic. The wait the lib measures is
    // completion_time - coalesce(booking_time, slot_start), so both are set.
    const slowStart = new Date('2026-09-14T09:15:00.000Z'); // Monday 09:15 UTC
    const fastStart = new Date('2026-09-14T11:15:00.000Z'); // Monday 11:15 UTC
    for (let i = 0; i < 4; i++) {
      const start = slowStart.toISOString();
      const end = new Date(slowStart.getTime() + 40 * 60000).toISOString();
      await sql`
        insert into tickets (queue_id, user_id, status, booking_time, service_start_time, completion_time)
        values (${queueId}, ${owner.id}, 'completed', ${start}, ${start}, ${end})`;
    }
    for (let i = 0; i < 4; i++) {
      const start = fastStart.toISOString();
      const end = new Date(fastStart.getTime() + 5 * 60000).toISOString();
      await sql`
        insert into tickets (queue_id, user_id, status, booking_time, service_start_time, completion_time)
        values (${queueId}, ${owner.id}, 'completed', ${start}, ${start}, ${end})`;
    }
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('returns the drift estimate and locks it for anonymous callers', async () => {
    const app = await getApp();
    const res = await app.inject({ method: 'GET', url: `/api/queues/${queueId}/forecast` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      samples: number;
      driftSeconds: number | null;
      unlocked: boolean;
    };
    expect(body.samples).toBe(8);
    // Drift is the typical visit length: (4 x 40 min + 4 x 5 min) / 8 = 22.5 min.
    expect(body.driftSeconds).toBeGreaterThan(0);
    expect(body.unlocked).toBe(false);
  });

  it('unlocks the estimate for a consumer subscriber', async () => {
    const app = await getApp();
    const upgrade = await app.inject({
      method: 'POST',
      url: '/api/account/subscription/mock-pay',
      payload: { planId: 'consumer_premium' },
      headers: auth(ownerToken),
    });
    expect(upgrade.statusCode, upgrade.body).toBe(200);

    const res = await app.inject({
      method: 'GET',
      url: `/api/queues/${queueId}/forecast`,
      headers: auth(ownerToken),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { unlocked: boolean; driftSeconds: number | null };
    expect(body.unlocked).toBe(true);
    expect(body.driftSeconds).not.toBeNull();
  });

  it('404s for an unknown queue', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: '/api/queues/00000000-0000-0000-0000-000000000000/forecast',
    });
    expect(res.statusCode).toBe(404);
  });
});
