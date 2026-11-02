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
import { dueOffsets, enqueueDueReminders, dispatchPending } from '../src/lib/reminders';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('booking reminders (J1)', () => {
  let userToken = '';
  let userId = '';
  let queueId = '';

  beforeAll(async () => {
    await getApp();
    const user = await createUser(`user-reminder-${Date.now()}@attndio.test`, { isOwner: true });
    userId = user.id;
    ids.userIds.push(user.id);
    // Booking reminders are sold with Personal (J9), so the fixture needs an
    // active consumer plan that includes the feature.
    await sql`insert into account_subscriptions (owner_id, kind, plan_id, started_at, expires_at)
      values (${user.id}, 'consumer', 'consumer_premium', now(), now() + interval '30 days')
      on conflict (owner_id, kind) do update set plan_id = 'consumer_premium',
        started_at = now(), expires_at = now() + interval '30 days'`;
    userToken = fixtureToken(user.email);
    const orgId = await createOrg(userToken, `org-reminder-${Date.now()}`);
    ids.orgIds.push(orgId);
    const queue = await createQueue(orgId, user.id, { mode: 'booking', name: 'reminder' });
    queueId = queue.id;
    ids.queueIds.push(queueId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('selects offsets whose firing window contains now', () => {
    const slot = new Date('2026-09-20T12:00:00.000Z');
    const offsets = [60, 30, 10];
    // Exactly 60 min before the slot: the 60-min offset is inside its window.
    expect(dueOffsets(slot, new Date('2026-09-20T11:00:30.000Z'), offsets, 2)).toEqual([60]);
    // 30 min before: only the 30-min offset is due (60 fired 30 min ago).
    expect(dueOffsets(slot, new Date('2026-09-20T11:30:30.000Z'), offsets, 2)).toEqual([30]);
    // Just before the slot: the 10-min offset is due.
    expect(dueOffsets(slot, new Date('2026-09-20T11:50:30.000Z'), offsets, 2)).toEqual([10]);
    // Before any window: none.
    expect(dueOffsets(slot, new Date('2026-09-20T10:30:00.000Z'), offsets, 2)).toEqual([]);
  });

  it('registers and removes a device token', async () => {
    const app = await getApp();
    const token = 'ExponentPushToken[test-device-1]';
    const add = await app.inject({
      method: 'POST',
      url: '/api/device-tokens',
      payload: { token, platform: 'android' },
      headers: auth(userToken),
    });
    expect(add.statusCode).toBe(200);

    const rows = await sql<{ user_id: string }[]>`
      select user_id from device_tokens where token = ${token}`;
    expect(rows[0].user_id).toBe(userId);

    const del = await app.inject({
      method: 'DELETE',
      url: '/api/device-tokens',
      payload: { token },
      headers: auth(userToken),
    });
    expect(del.statusCode).toBe(200);
    const after = await sql`select 1 from device_tokens where token = ${token}`;
    expect(after.length).toBe(0);
  });

  it('enqueues each booking offset exactly once and skips users without a device', async () => {
    // A booking 30 minutes out: the 60-min offset fired ~30 min ago (outside the
    // 2-min window), the 30-min offset is due now.
    const slot = new Date(Date.now() + 30 * 60_000);
    const inserted = await sql<{ id: string }[]>`
      insert into tickets (queue_id, user_id, status, booking_time, slot_start, slot_end)
      values (${queueId}, ${userId}, 'waiting', now(), ${slot.toISOString()}, ${new Date(
        slot.getTime() + 30 * 60_000,
      ).toISOString()})
      returning id`;
    const ticketId = inserted[0].id;

    const enqueued = await enqueueDueReminders(new Date());
    expect(enqueued).toBeGreaterThanOrEqual(1);

    const keys = await sql<{ dedupe_key: string; data: { type?: string; queueId?: string } }[]>`
      select dedupe_key, data from notifications where ticket_id = ${ticketId}`;
    expect(keys.map((k) => k.dedupe_key).sort()).toEqual([`booking:${ticketId}:30`]);
    expect(keys[0].data).toMatchObject({ type: 'booking_reminder', queueId });

    // Second pass inserts nothing (idempotent).
    const again = await enqueueDueReminders(new Date());
    expect(again).toBe(0);

    // No device registered → dispatch marks it skipped, not failed.
    await dispatchPending();
    const after = await sql<{ status: string }[]>`
      select status from notifications where ticket_id = ${ticketId}`;
    expect(after[0].status).toBe('skipped');
  });

  it('does not enqueue reminders for a free consumer plan', async () => {
    const free = await createUser(`user-reminder-free-${Date.now()}@attndio.test`);
    ids.userIds.push(free.id);
    const slot = new Date(Date.now() + 30 * 60_000);
    const inserted = await sql<{ id: string }[]>`
      insert into tickets (queue_id, user_id, status, booking_time, slot_start, slot_end)
      values (${queueId}, ${free.id}, 'waiting', now(), ${slot.toISOString()}, ${new Date(
        slot.getTime() + 30 * 60_000,
      ).toISOString()})
      returning id`;
    const ticketId = inserted[0].id;

    await enqueueDueReminders(new Date());

    const rows = await sql`select 1 from notifications where ticket_id = ${ticketId}`;
    expect(rows).toHaveLength(0);
  });

  it('builds reminder content in the recipient profile locale', async () => {
    await sql`update profiles set locale = 'ru' where id = ${userId}`;
    await sql`update queues set timezone = 'Pacific/Honolulu' where id = ${queueId}`;
    const slot = new Date(Date.now() + 30 * 60_000);
    const inserted = await sql<{ id: string }[]>`
      insert into tickets (queue_id, user_id, status, booking_time, slot_start, slot_end)
      values (${queueId}, ${userId}, 'waiting', now(), ${slot.toISOString()}, ${new Date(
        slot.getTime() + 30 * 60_000,
      ).toISOString()})
      returning id`;
    const ticketId = inserted[0].id;

    const enqueued = await enqueueDueReminders(new Date());
    expect(enqueued).toBeGreaterThanOrEqual(1);

    const rows = await sql<{ title: string; content: string }[]>`
      select title, content from notifications where ticket_id = ${ticketId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toContain('через 30 мин');
    expect(rows[0].content).toContain('Пора идти');
    expect(rows[0].content).toContain(new Intl.DateTimeFormat('ru', { timeZone: 'Pacific/Honolulu', hour: '2-digit', minute: '2-digit' }).format(slot));
  });
});
