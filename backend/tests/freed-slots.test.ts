import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
  autoApply = false,
): Promise<number> {
  const app = await getApp();
  const res = await app.inject({
    method: 'PUT',
    url: `/api/queues/${queueId}/slot-watch`,
    payload: { rangeStart: from.toISOString(), rangeEnd: to.toISOString(), autoApply },
    headers: auth(token),
  });
  return res.statusCode;
}

async function book(token: string, queueId: string, start: Date, end: Date) {
  const app = await getApp();
  return app.inject({
    method: 'POST',
    url: '/api/tickets/book',
    payload: { queueId, slotStart: start.toISOString(), slotEnd: end.toISOString() },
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

async function myOffers(token: string) {
  const app = await getApp();
  const res = await app.inject({ method: 'GET', url: '/api/offers', headers: auth(token) });
  expect(res.statusCode).toBe(200);
  return (res.json() as { offers: { id: string; slot_start: string; queue_id: string }[] }).offers;
}

describe('freed-slot alerts + range picker (J3)', () => {
  beforeAll(async () => {
    await getApp();
    const owner = await createUser(`owner-freed-${Date.now()}@arrivio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = await login(owner.email);
    orgId = await createOrg(ownerToken, `org-freed-${Date.now()}`);
    ids.orgIds.push(orgId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('rejects a watch for a free consumer', async () => {
    const free = await newCustomer(`free-freed-${Date.now()}@arrivio.test`);
    const queueId = await newQueue('freed-gate');
    const status = await saveWatch(free.token, queueId, at(0), at(3));
    expect(status).toBe(403);
  });

  it('stores a watch and reports density = users applied / selected slots', async () => {
    const queueId = await newQueue('freed-density');
    const a = await premium(`dens-a-${Date.now()}@arrivio.test`);
    const b = await premium(`dens-b-${Date.now()}@arrivio.test`);

    expect(await saveWatch(a.token, queueId, at(0), at(3))).toBe(200);
    const app = await getApp();
    const slots = [at(0), at(1), at(2)].map((d) => d.toISOString());

    const before = await app.inject({
      method: 'POST',
      url: `/api/queues/${queueId}/slot-density`,
      payload: { slots },
      headers: auth(a.token),
    });
    expect(before.statusCode, before.body).toBe(200);
    const b0 = before.json() as { applied: number; slots: number; density: number };
    expect(b0.applied).toBe(0);
    expect(b0.slots).toBe(3);

    // A second subscriber applied to an overlapping range: density rises.
    expect(await saveWatch(b.token, queueId, at(1), at(4))).toBe(200);
    const after = await app.inject({
      method: 'POST',
      url: `/api/queues/${queueId}/slot-density`,
      payload: { slots },
      headers: auth(a.token),
    });
    const b1 = after.json() as { applied: number };
    expect(b1.applied).toBe(1);
  });

  it('reports occupancy and cascades offers FIFO, then unlocks', async () => {
    const queueId = await newQueue('freed-fifo');
    const first = await premium(`fifo-first-${Date.now()}@arrivio.test`);
    const second = await premium(`fifo-second-${Date.now()}@arrivio.test`);
    const filler = await newCustomer(`fifo-filler-${Date.now()}@arrivio.test`);

    expect(await saveWatch(first.token, queueId, at(0), at(4))).toBe(200);
    expect(await saveWatch(second.token, queueId, at(0), at(4))).toBe(200);

    // Filler occupies the only seat at at(2); occupancy shows it full.
    const booked = await book(filler.token, queueId, at(2), at(2.5));
    expect(booked.statusCode, booked.body).toBe(200);
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;

    const app = await getApp();
    const occ = await app.inject({
      method: 'POST',
      url: `/api/queues/${queueId}/occupancy`,
      payload: { slots: [at(2).toISOString()] },
      headers: auth(first.token),
    });
    expect(occ.statusCode, occ.body).toBe(200);
    const occSlot = (occ.json() as { slots: { taken: number; capacity: number }[] }).slots[0];
    expect(occSlot.taken).toBe(1);
    expect(occSlot.capacity).toBe(1);

    expect((await cancel(filler.token, ticketId)).statusCode).toBe(200);
    await runFreedSlotPass();

    // FIFO: only the older watcher is offered the slot.
    const firstOffers = await myOffers(first.token);
    const secondOffers = await myOffers(second.token);
    expect(firstOffers.filter((o) => o.queue_id === queueId)).toHaveLength(1);
    expect(secondOffers.filter((o) => o.queue_id === queueId)).toHaveLength(0);

    // While locked for a subscriber, nobody else may take the slot.
    const blocked = await book(filler.token, queueId, at(2), at(2.5));
    expect(blocked.statusCode, blocked.body).toBe(409);
    expect((blocked.json() as { code?: string }).code).toBe('slot_reserved');

    // Decline → next watcher; decline again → nobody left, slot unlocks.
    const offerId = firstOffers.find((o) => o.queue_id === queueId)!.id;
    expect(
      (await app.inject({ method: 'POST', url: `/api/offers/${offerId}/decline`, headers: auth(first.token) })).statusCode,
    ).toBe(200);
    await runFreedSlotPass();

    const moved = await myOffers(second.token);
    expect(moved.filter((o) => o.queue_id === queueId)).toHaveLength(1);
    expect(
      (await app.inject({ method: 'POST', url: `/api/offers/${moved[0].id}/decline`, headers: auth(second.token) })).statusCode,
    ).toBe(200);
    await runFreedSlotPass();

    expect((await myOffers(second.token)).filter((o) => o.queue_id === queueId)).toHaveLength(0);
    const open = await book(filler.token, queueId, at(2), at(2.5));
    expect(open.statusCode, open.body).toBe(200);
  }, 60000);

  it('claims a freed slot by swapping the existing booking', async () => {
    const queueId = await newQueue('freed-swap');
    const a = await premium(`swap-a-${Date.now()}@arrivio.test`);
    const b = await premium(`swap-b-${Date.now()}@arrivio.test`);
    const filler = await newCustomer(`swap-filler-${Date.now()}@arrivio.test`);

    expect(await saveWatch(a.token, queueId, at(0), at(8))).toBe(200);
    expect(await saveWatch(b.token, queueId, at(0), at(8))).toBe(200);

    // a already holds a ticket at at(6); the freed slot is at(4).
    const held = await book(a.token, queueId, at(6), at(6.5));
    expect(held.statusCode, held.body).toBe(200);
    const fillerTicket = await book(filler.token, queueId, at(4), at(4.5));
    expect(fillerTicket.statusCode, fillerTicket.body).toBe(200);
    const fillerId = (fillerTicket.json() as { ticket: { id: string } }).ticket.id;
    expect((await cancel(filler.token, fillerId)).statusCode).toBe(200);

    await runFreedSlotPass();
    const offered = (await myOffers(a.token)).find((o) => o.queue_id === queueId);
    expect(offered).toBeTruthy();

    const app = await getApp();
    const claim = await app.inject({
      method: 'POST',
      url: `/api/offers/${offered!.id}/claim`,
      headers: auth(a.token),
    });
    expect(claim.statusCode, claim.body).toBe(200);

    // a's ticket moved to the freed slot; their watch is fulfilled.
    const rows = await sql<{ slot_start: string }[]>`
      select slot_start from tickets
      where queue_id = ${queueId} and user_id = ${a.id} and status = 'waiting'`;
    expect(new Date(rows[0].slot_start).toISOString()).toBe(at(4).toISOString());
    const watchRes = await app.inject({
      method: 'GET',
      url: `/api/queues/${queueId}/slot-watch`,
      headers: auth(a.token),
    });
    expect((watchRes.json() as { watch: unknown }).watch).toBeNull();

    // The old spot frees in turn and is re-drawn to the next subscriber.
    await runFreedSlotPass();
    const bOffers = (await myOffers(b.token)).filter((o) => o.queue_id === queueId);
    expect(bOffers).toHaveLength(1);
    expect(new Date(bOffers[0].slot_start).toISOString()).toBe(at(6).toISOString());
  }, 60000);

  it('auto-applies for a hands-off subscriber', async () => {
    const queueId = await newQueue('freed-auto');
    const auto = await premium(`auto-${Date.now()}@arrivio.test`);
    const filler = await newCustomer(`auto-filler-${Date.now()}@arrivio.test`);

    expect(await saveWatch(auto.token, queueId, at(0), at(4), true)).toBe(200);
    const booked = await book(filler.token, queueId, at(2), at(2.5));
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;
    expect((await cancel(filler.token, ticketId)).statusCode).toBe(200);

    await runFreedSlotPass();

    // Claimed without any pending offer left for the user to answer.
    expect((await myOffers(auto.token)).filter((o) => o.queue_id === queueId)).toHaveLength(0);
    const rows = await sql<{ slot_start: string }[]>`
      select slot_start from tickets
      where queue_id = ${queueId} and user_id = ${auto.id} and status = 'waiting'`;
    expect(rows).toHaveLength(1);
    expect(new Date(rows[0].slot_start).toISOString()).toBe(at(2).toISOString());
  }, 60000);

  it('spreads two freed slots across two watchers (one live offer each)', async () => {
    const queueId = await newQueue('freed-spread');
    const first = await premium(`spread-first-${Date.now()}@arrivio.test`);
    const second = await premium(`spread-second-${Date.now()}@arrivio.test`);
    const f1 = await newCustomer(`spread-f1-${Date.now()}@arrivio.test`);
    const f2 = await newCustomer(`spread-f2-${Date.now()}@arrivio.test`);

    expect(await saveWatch(first.token, queueId, at(0), at(4))).toBe(200);
    expect(await saveWatch(second.token, queueId, at(0), at(4))).toBe(200);

    const b1 = await book(f1.token, queueId, at(1), at(1.5));
    const b2 = await book(f2.token, queueId, at(2), at(2.5));
    expect(b1.statusCode, b1.body).toBe(200);
    expect(b2.statusCode, b2.body).toBe(200);
    expect(
      (await cancel(f1.token, (b1.json() as { ticket: { id: string } }).ticket.id)).statusCode,
    ).toBe(200);
    expect(
      (await cancel(f2.token, (b2.json() as { ticket: { id: string } }).ticket.id)).statusCode,
    ).toBe(200);

    await runFreedSlotPass();

    // The older watcher would otherwise take both; the second freed slot must
    // go to the next watcher in line.
    expect((await myOffers(first.token)).filter((o) => o.queue_id === queueId)).toHaveLength(1);
    expect((await myOffers(second.token)).filter((o) => o.queue_id === queueId)).toHaveLength(1);
  }, 60000);

  it('reports per-day occupancy for the day-granularity picker', async () => {
    const queueId = await newQueue('freed-dayocc');
    const customer = await newCustomer(`dayocc-${Date.now()}@arrivio.test`);
    const booked = await book(customer.token, queueId, at(2), at(2.5));
    expect(booked.statusCode, booked.body).toBe(200);

    const dayStart = new Date(at(2));
    dayStart.setHours(0, 0, 0, 0);
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/queues/${queueId}/day-occupancy`,
      payload: { days: [dayStart.toISOString()] },
      headers: auth(customer.token),
    });
    expect(res.statusCode, res.body).toBe(200);
    const days = (res.json() as { days: { day: string; taken: number }[] }).days;
    expect(days).toHaveLength(1);
    expect(days[0].taken).toBe(1);
  }, 60000);
});
