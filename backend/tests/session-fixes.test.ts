import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
  login,
} from './helpers';
import { sql } from '../src/db';
import { runFreedSlotPass } from '../src/lib/freedSlots';

/**
 * Regression coverage for the fixes made while building per-service freed-slot
 * alerts:
 *  - WS subscribe must accept a watcher (no ticket) and a valid token, and must
 *    reject a bad token (the un-awaited async `jwt.verify` made every subscribe
 *    fail as `invalid token`).
 *  - The offer lock window equals the slot duration, not a fixed value.
 *  - The freed-slot push carries routing data (queue/assignment/offer).
 *  - Capacity is per service; a service with no operators is `unstaffed`.
 *  - A booking queue cannot go active without a staffed service.
 */

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

let ownerId = '';
let ownerToken = '';
let orgId = '';

const base = Date.now() + 6 * 3600_000;
function at(hours: number): Date {
  return new Date(base + hours * 3600_000);
}

async function newQueue(name: string): Promise<string> {
  const q = await createQueue(orgId, ownerId, { mode: 'booking', name });
  ids.queueIds.push(q.id);
  return q.id;
}

/** Fresh consumer upgraded to the paid consumer plan (freed_slots granted). */
async function premium(email: string): Promise<{ id: string; token: string }> {
  const u = await createUser(email);
  ids.userIds.push(u.id);
  const token = await login(u.email);
  const app = await getApp();
  const res = await app.inject({
    method: 'POST',
    url: '/api/account/subscription/mock-pay',
    payload: { planId: 'consumer_premium' },
    headers: auth(token),
  });
  expect(res.statusCode, res.body).toBe(200);
  return { id: u.id, token };
}

async function newCustomer(email: string): Promise<{ id: string; token: string }> {
  const u = await createUser(email);
  ids.userIds.push(u.id);
  const token = await login(u.email);
  return { id: u.id, token };
}

async function saveWatch(
  token: string,
  queueId: string,
  from: Date,
  to: Date,
  assignmentId?: string,
): Promise<number> {
  const app = await getApp();
  const res = await app.inject({
    method: 'PUT',
    url: `/api/queues/${queueId}/slot-watch`,
    payload: {
      rangeStart: from.toISOString(),
      rangeEnd: to.toISOString(),
      assignmentId: assignmentId ?? null,
    },
    headers: auth(token),
  });
  return res.statusCode;
}

async function book(
  token: string,
  queueId: string,
  start: Date,
  end: Date,
  assignmentId?: string,
) {
  const app = await getApp();
  return app.inject({
    method: 'POST',
    url: '/api/tickets/book',
    payload: {
      queueId,
      assignmentId: assignmentId ?? null,
      slotStart: start.toISOString(),
      slotEnd: end.toISOString(),
    },
    headers: auth(token),
  });
}

async function cancel(token: string, ticketId: string) {
  const app = await getApp();
  return app.inject({
    method: 'POST',
    url: `/api/tickets/${ticketId}/cancel`,
    headers: auth(token),
  });
}

function opened(ws: WebSocket): Promise<void> {
  return new Promise((resolve) => ws.once('open', () => resolve()));
}

function nextMessage(ws: WebSocket, timeoutMs = 4000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('ws message timeout')), timeoutMs);
    ws.once('message', (data) => {
      clearTimeout(timer);
      resolve(JSON.parse(String(data)) as Record<string, unknown>);
    });
  });
}

async function myOffers(token: string) {
  const app = await getApp();
  const res = await app.inject({ method: 'GET', url: '/api/offers', headers: auth(token) });
  expect(res.statusCode).toBe(200);
  return (res.json() as { offers: { id: string; queue_id: string }[] }).offers;
}

describe('session fixes (per-service slots, realtime, guards)', () => {
  beforeAll(async () => {
    await getApp();
    const owner = await createUser(`owner-fix-${Date.now()}@arrivio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = await login(owner.email);
    orgId = await createOrg(ownerToken, `org-fix-${Date.now()}`);
    ids.orgIds.push(orgId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('WS: a watcher subscribes, a bad token is rejected, a stranger is denied', async () => {
    const app = await getApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const port = (app.server.address() as { port: number }).port;
    const url = `ws://127.0.0.1:${port}/ws`;

    const queueId = await newQueue('fix-ws');
    const watcher = await premium(`ws-watcher-${Date.now()}@arrivio.test`);
    expect(await saveWatch(watcher.token, queueId, at(0), at(4))).toBe(200);

    // Valid watcher (no ticket, not staff) → subscribed.
    const a = new WebSocket(url);
    await opened(a);
    a.send(JSON.stringify({ type: 'subscribe', queueId, token: watcher.token }));
    expect(await nextMessage(a)).toMatchObject({ type: 'subscribed', queueId });
    a.close();

    // Garbage token → invalid token (the un-awaited async verify regression).
    const b = new WebSocket(url);
    await opened(b);
    b.send(JSON.stringify({ type: 'subscribe', queueId, token: 'not-a-jwt' }));
    expect(await nextMessage(b)).toMatchObject({ type: 'error', message: 'invalid token' });
    b.close();

    // A signed-in stranger may subscribe to a public (listed + active) queue —
    // the booking/browse flow needs live updates without a ticket or watch.
    const stranger = await newCustomer(`ws-stranger-${Date.now()}@arrivio.test`);
    const c = new WebSocket(url);
    await opened(c);
    c.send(JSON.stringify({ type: 'subscribe', queueId, token: stranger.token }));
    expect(await nextMessage(c)).toMatchObject({ type: 'subscribed', queueId });
    c.close();

    // ...but an unlisted queue still requires a relationship to it.
    await sql`update queues set visibility = 'unlisted' where id = ${queueId}`;
    const d = new WebSocket(url);
    await opened(d);
    d.send(JSON.stringify({ type: 'subscribe', queueId, token: stranger.token }));
    expect(await nextMessage(d)).toMatchObject({ type: 'error', message: 'queue access denied' });
    d.close();
  }, 60000);

  it('locks a freed slot for exactly the slot duration', async () => {
    const queueId = await newQueue('fix-window');
    await sql`update queues set slot_duration = 25 where id = ${queueId}`;
    const watcher = await premium(`window-${Date.now()}@arrivio.test`);
    expect(await saveWatch(watcher.token, queueId, at(0), at(4))).toBe(200);
    const filler = await newCustomer(`window-filler-${Date.now()}@arrivio.test`);

    const booked = await book(filler.token, queueId, at(2), at(2.5));
    expect(booked.statusCode, booked.body).toBe(200);
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;
    expect((await cancel(filler.token, ticketId)).statusCode).toBe(200);

    await runFreedSlotPass();

    const rows = await sql<{ window_min: number }[]>`
      select (extract(epoch from (expires_at - created_at)) / 60)::int as window_min
      from slot_offers where user_id = ${watcher.id} and status = 'pending'`;
    expect(rows[0]?.window_min).toBe(25);
  }, 60000);

  it('caps active alerts per period and updates a service in place', async () => {
    const queueId = await newQueue('fix-quota');
    // The plan allows one active alert per service and 3 per period.
    const services = await sql<{ id: string }[]>`
      insert into queue_assignments (queue_id, name, scope, sort_order)
      select ${queueId}, 'S' || g, 'queue', g from generate_series(1, 4) g
      returning id`;
    const watcher = await premium(`quota-${Date.now()}@arrivio.test`);

    expect(await saveWatch(watcher.token, queueId, at(0), at(4), services[0].id)).toBe(200);
    expect(await saveWatch(watcher.token, queueId, at(0), at(4), services[1].id)).toBe(200);
    expect(await saveWatch(watcher.token, queueId, at(0), at(4), services[2].id)).toBe(200);
    // Re-saving the same service updates in place and consumes no extra slot.
    expect(await saveWatch(watcher.token, queueId, at(1), at(4), services[0].id)).toBe(200);
    // A fourth distinct service exceeds the quota.
    expect(await saveWatch(watcher.token, queueId, at(0), at(4), services[3].id)).toBe(403);
  }, 60000);

  it('offers are private: another user cannot see or claim them', async () => {
    const queueId = await newQueue('fix-offerscope');
    const staffed = (await sql<{ id: string }[]>`
      select id from queue_assignments where queue_id = ${queueId} and name = 'Default'`)[0];
    const watcher = await premium(`scope-watcher-${Date.now()}@arrivio.test`);
    expect(await saveWatch(watcher.token, queueId, at(0), at(4), staffed.id)).toBe(200);
    const filler = await newCustomer(`scope-filler-${Date.now()}@arrivio.test`);
    const other = await newCustomer(`scope-other-${Date.now()}@arrivio.test`);

    const booked = await book(filler.token, queueId, at(2), at(2.5), staffed.id);
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;
    expect((await cancel(filler.token, ticketId)).statusCode).toBe(200);
    await runFreedSlotPass();

    const offered = (await myOffers(watcher.token)).filter((o) => o.queue_id === queueId);
    expect(offered).toHaveLength(1);
    // The other user sees none of it...
    expect((await myOffers(other.token)).filter((o) => o.queue_id === queueId)).toHaveLength(0);

    // ...and cannot claim or decline someone else's offer.
    const app = await getApp();
    for (const action of ['claim', 'decline']) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/offers/${offered[0].id}/${action}`,
        headers: auth(other.token),
      });
      expect(res.statusCode, res.body).toBe(403);
    }
  }, 60000);

  it('a slot held by a pending offer reads as taken to other users', async () => {
    const queueId = await newQueue('fix-reserved');
    const staffed = (await sql<{ id: string }[]>`
      select id from queue_assignments where queue_id = ${queueId} and name = 'Default'`)[0];
    const watcher = await premium(`res-watcher-${Date.now()}@arrivio.test`);
    expect(await saveWatch(watcher.token, queueId, at(0), at(4), staffed.id)).toBe(200);
    const filler = await newCustomer(`res-filler-${Date.now()}@arrivio.test`);
    const other = await newCustomer(`res-other-${Date.now()}@arrivio.test`);

    const booked = await book(filler.token, queueId, at(2), at(2.5), staffed.id);
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;
    expect((await cancel(filler.token, ticketId)).statusCode).toBe(200);
    await runFreedSlotPass();

    const app = await getApp();
    const occ = await app.inject({
      method: 'POST',
      url: `/api/queues/${queueId}/occupancy`,
      payload: { slots: [at(2).toISOString()], assignmentId: staffed.id },
      headers: auth(other.token),
    });
    expect(occ.statusCode, occ.body).toBe(200);
    const slot = (occ.json() as { slots: { taken: number; capacity: number }[] }).slots[0];
    expect(slot.taken).toBe(slot.capacity);

    // And the reservation is enforced on booking, not just displayed.
    const blocked = await book(other.token, queueId, at(2), at(2.5), staffed.id);
    expect(blocked.statusCode, blocked.body).toBe(409);
    expect((blocked.json() as { code?: string }).code).toBe('slot_reserved');
  }, 60000);

  it('push carries routing data and is deduped by offer', async () => {
    const queueId = await newQueue('fix-notify');
    const staffed = (await sql<{ id: string }[]>`
      select id from queue_assignments where queue_id = ${queueId} and name = 'Default'`)[0];
    const watcher = await premium(`notify-${Date.now()}@arrivio.test`);
    expect(await saveWatch(watcher.token, queueId, at(0), at(4), staffed.id)).toBe(200);
    const filler = await newCustomer(`notify-filler-${Date.now()}@arrivio.test`);

    // Book against the service so the release (and the push) carry its id.
    const booked = await book(filler.token, queueId, at(2), at(2.5), staffed.id);
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;
    expect((await cancel(filler.token, ticketId)).statusCode).toBe(200);

    await runFreedSlotPass();

    const offers = await sql<{ id: string }[]>`
      select id from slot_offers where user_id = ${watcher.id} and status = 'pending'`;
    expect(offers.length, 'offer created').toBe(1);

    const rows = await sql<{ data: unknown; dedupe_key: string }[]>`
      select data, dedupe_key from notifications
      where user_id = ${watcher.id} and type = 'freed_slot'
      order by created_at desc limit 1`;
    expect(rows.length, JSON.stringify(rows)).toBe(1);
    // postgres.js may hand jsonb back as text depending on the column type.
    const data = (
      typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data
    ) as { type: string; queueId: string; assignmentId: string; offerId: string };
    expect(data.type).toBe('freed_slot');
    expect(data.queueId).toBe(queueId);
    expect(typeof data.assignmentId).toBe('string');
    expect(data.offerId).toBeTruthy();
    expect(rows[0].dedupe_key).toBe(`freed:${data.offerId}`);
  }, 60000);

  it('capacity is per service and an unstaffed service refuses booking', async () => {
    const queueId = await newQueue('fix-cap');
    const staffed = (await sql<{ id: string }[]>`
      select id from queue_assignments where queue_id = ${queueId} and name = 'Default'`)[0];
    const empty = (await sql<{ id: string }[]>`
      insert into queue_assignments (queue_id, name, scope, sort_order)
      values (${queueId}, 'Empty', 'queue', 1) returning id`)[0];

    const a = await newCustomer(`cap-a-${Date.now()}@arrivio.test`);
    const b = await newCustomer(`cap-b-${Date.now()}@arrivio.test`);
    const c = await newCustomer(`cap-c-${Date.now()}@arrivio.test`);

    const first = await book(a.token, queueId, at(1), at(1.5), staffed.id);
    expect(first.statusCode, first.body).toBe(200);
    const second = await book(b.token, queueId, at(1), at(1.5), staffed.id);
    expect(second.statusCode, second.body).toBe(400);
    expect((second.json() as { code?: string }).code).toBe('slot_full');

    // A fresh user, so the per-user active-ticket check doesn't fire first.
    const unstaffed = await book(c.token, queueId, at(2), at(2.5), empty.id);
    expect(unstaffed.statusCode, unstaffed.body).toBe(409);
    expect((unstaffed.json() as { code?: string }).code).toBe('unstaffed');
  }, 60000);

  it('a booking queue cannot go active without a staffed service', async () => {
    const queueId = await newQueue('fix-guard');
    // Strip the only operator, pause the queue, then try to activate. The
    // trigger only guards the paused/closed -> active transition, so the
    // queue must not already be active when we test the guard.
    await sql`delete from operator_assignments where queue_id = ${queueId}`;
    await sql`update queues set status = 'paused' where id = ${queueId}`;
    await expect(
      sql`update queues set status = 'active' where id = ${queueId}`,
    ).rejects.toThrow();
  }, 60000);
});
