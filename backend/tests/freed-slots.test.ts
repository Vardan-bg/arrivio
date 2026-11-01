import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
  selectRegion,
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
  const token = u.token;
  const app = await getApp();
  await selectRegion(token);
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
  const token = u.token;
  return { id: u.id, token };
}

async function saveWatch(
  token: string,
  queueId: string,
  from: Date,
  to: Date,
  autoApply = false,
  reAlert = false,
): Promise<number> {
  const app = await getApp();
  const res = await app.inject({
    method: 'PUT',
    url: `/api/queues/${queueId}/slot-watch`,
    payload: {
      rangeStart: from.toISOString(),
      rangeEnd: to.toISOString(),
      autoApply,
      reAlert,
    },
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
  return (
    res.json() as {
      offers: { id: string; slot_start: string; queue_id: string; expires_at: string }[];
    }
  ).offers;
}

async function listWatches(token: string) {
  const app = await getApp();
  const res = await app.inject({ method: 'GET', url: '/api/watches', headers: auth(token) });
  expect(res.statusCode).toBe(200);
  return (
    res.json() as {
      watches: {
        queue_id: string;
        offer_id: string | null;
        active: boolean;
        missed_at: string | null;
      }[];
    }
  ).watches;
}

describe('freed-slot alerts + range picker (J3)', () => {
  beforeAll(async () => {
    await getApp();
    const owner = await createUser(`owner-freed-${Date.now()}@attndio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = owner.token;
    orgId = await createOrg(ownerToken, `org-freed-${Date.now()}`);
    ids.orgIds.push(orgId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('rejects a watch for a free consumer', async () => {
    const free = await newCustomer(`free-freed-${Date.now()}@attndio.test`);
    const queueId = await newQueue('freed-gate');
    const status = await saveWatch(free.token, queueId, at(0), at(3));
    expect(status).toBe(403);
  });

  it('stores a watch and reports density = users applied / selected slots', async () => {
    const queueId = await newQueue('freed-density');
    const a = await premium(`dens-a-${Date.now()}@attndio.test`);
    const b = await premium(`dens-b-${Date.now()}@attndio.test`);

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
    await sql`update queues set timezone = 'Pacific/Honolulu' where id = ${queueId}`;
    const first = await premium(`fifo-first-${Date.now()}@attndio.test`);
    const second = await premium(`fifo-second-${Date.now()}@attndio.test`);
    const filler = await newCustomer(`fifo-filler-${Date.now()}@attndio.test`);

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
    const notices = await sql<
      { content: string }[]
    >`select content from notifications where user_id = ${first.id} and type = 'freed_slot'`;
    expect(notices[0].content).toContain(
      new Intl.DateTimeFormat('en', {
        timeZone: 'Pacific/Honolulu',
        hour: '2-digit',
        minute: '2-digit',
      }).format(at(2)),
    );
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
      (
        await app.inject({
          method: 'POST',
          url: `/api/offers/${offerId}/decline`,
          headers: auth(first.token),
        })
      ).statusCode,
    ).toBe(200);
    await runFreedSlotPass();

    const moved = await myOffers(second.token);
    expect(moved.filter((o) => o.queue_id === queueId)).toHaveLength(1);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/offers/${moved[0].id}/decline`,
          headers: auth(second.token),
        })
      ).statusCode,
    ).toBe(200);
    await runFreedSlotPass();

    expect((await myOffers(second.token)).filter((o) => o.queue_id === queueId)).toHaveLength(0);
    const open = await book(filler.token, queueId, at(2), at(2.5));
    expect(open.statusCode, open.body).toBe(200);
  }, 60000);

  it('claims a freed slot by swapping the existing booking', async () => {
    const queueId = await newQueue('freed-swap');
    const a = await premium(`swap-a-${Date.now()}@attndio.test`);
    const b = await premium(`swap-b-${Date.now()}@attndio.test`);
    const filler = await newCustomer(`swap-filler-${Date.now()}@attndio.test`);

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
    const auto = await premium(`auto-${Date.now()}@attndio.test`);
    const filler = await newCustomer(`auto-filler-${Date.now()}@attndio.test`);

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
    const first = await premium(`spread-first-${Date.now()}@attndio.test`);
    const second = await premium(`spread-second-${Date.now()}@attndio.test`);
    const f1 = await newCustomer(`spread-f1-${Date.now()}@attndio.test`);
    const f2 = await newCustomer(`spread-f2-${Date.now()}@attndio.test`);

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

    // The manage list surfaces the live offer on the watch (drives the "found"
    // badge in the client).
    const listed = (await listWatches(first.token)).filter((w) => w.queue_id === queueId);
    expect(listed).toHaveLength(1);
    expect(listed[0].offer_id).toBeTruthy();
  }, 60000);

  it('ends the watch on a missed offer and lets a re-arm bring it back', async () => {
    const queueId = await newQueue('freed-missed');
    const first = await premium(`miss-first-${Date.now()}@attndio.test`);
    const second = await premium(`miss-second-${Date.now()}@attndio.test`);
    const f = await newCustomer(`miss-f-${Date.now()}@attndio.test`);

    expect(await saveWatch(first.token, queueId, at(0), at(4))).toBe(200);
    expect(await saveWatch(second.token, queueId, at(0), at(4))).toBe(200);

    const b = await book(f.token, queueId, at(1), at(1.5));
    expect(b.statusCode, b.body).toBe(200);
    const cancelled = await cancel(f.token, (b.json() as { ticket: { id: string } }).ticket.id);
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    await runFreedSlotPass();

    const firstOffer = (await myOffers(first.token)).find((o) => o.queue_id === queueId);
    expect(firstOffer).toBeTruthy();

    // The window lapses → the offer expires and the watch ends as "missed" (it
    // stays listed), and the slot cascades to the next watcher.
    await runFreedSlotPass(new Date(Date.now() + 60 * 60_000));
    const missed = (await listWatches(first.token)).filter((w) => w.queue_id === queueId);
    expect(missed).toHaveLength(1);
    expect(missed[0].active).toBe(false);
    expect(missed[0].missed_at).toBeTruthy();
    expect((await myOffers(second.token)).filter((o) => o.queue_id === queueId)).toHaveLength(1);

    // Re-arming brings it back.
    const app = await getApp();
    const rearm = await app.inject({
      method: 'PUT',
      url: `/api/queues/${queueId}/slot-watch`,
      payload: { rangeStart: at(0).toISOString(), rangeEnd: at(4).toISOString() },
      headers: auth(first.token),
    });
    expect(rearm.statusCode, rearm.body).toBe(200);
    expect((rearm.json() as { watch: { active: boolean } }).watch.active).toBe(true);
  }, 90000);

  it('removes a missed alert from the list (Remove clears the missed flag)', async () => {
    const queueId = await newQueue('freed-remove');
    const watcher = await premium(`rm-${Date.now()}@attndio.test`);
    const filler = await newCustomer(`rm-f-${Date.now()}@attndio.test`);

    expect(await saveWatch(watcher.token, queueId, at(0), at(4))).toBe(200);
    const b = await book(filler.token, queueId, at(1), at(1.5));
    expect(b.statusCode, b.body).toBe(200);
    await cancel(filler.token, (b.json() as { ticket: { id: string } }).ticket.id);
    await runFreedSlotPass();

    // Offer lapses → the watch is missed, but still listed so it can be re-armed.
    await runFreedSlotPass(new Date(Date.now() + 60 * 60_000));
    const missed = (await listWatches(watcher.token)).filter((w) => w.queue_id === queueId);
    expect(missed).toHaveLength(1);
    expect(missed[0].active).toBe(false);
    expect(missed[0].missed_at).toBeTruthy();

    // Remove must actually remove it (regression: deactivate left missed_at set,
    // so the alert stayed in the list).
    const app = await getApp();
    const del = await app.inject({
      method: 'DELETE',
      url: `/api/queues/${queueId}/slot-watch`,
      headers: auth(watcher.token),
    });
    expect(del.statusCode, del.body).toBe(200);
    expect((await listWatches(watcher.token)).filter((w) => w.queue_id === queueId)).toHaveLength(
      0,
    );

    const row = await sql<{ active: boolean; missed_at: string | null }[]>`
      select active, missed_at from slot_watches
      where queue_id = ${queueId} and user_id = ${watcher.id}`;
    expect(row[0]?.active).toBe(false);
    expect(row[0]?.missed_at).toBeNull();
  }, 90000);

  it('removing an alert withdraws its pending offer and stops the re-alert', async () => {
    const queueId = await newQueue('freed-remove-offer');
    const first = await premium(`ro-first-${Date.now()}@attndio.test`);
    const second = await premium(`ro-second-${Date.now()}@attndio.test`);
    const filler = await newCustomer(`ro-filler-${Date.now()}@attndio.test`);

    expect(await saveWatch(first.token, queueId, at(0), at(4), false, true)).toBe(200);
    expect(await saveWatch(second.token, queueId, at(0), at(4))).toBe(200);

    const b = await book(filler.token, queueId, at(1), at(1.5));
    expect(b.statusCode, b.body).toBe(200);
    await cancel(filler.token, (b.json() as { ticket: { id: string } }).ticket.id);
    await runFreedSlotPass();

    const offer = (await myOffers(first.token)).find((o) => o.queue_id === queueId);
    expect(offer).toBeTruthy();

    // Force the repeating alarm to be due, then remove the alert.
    await sql`update slot_offers set last_notified_at = null where id = ${offer!.id}`;
    const app = await getApp();
    const del = await app.inject({
      method: 'DELETE',
      url: `/api/queues/${queueId}/slot-watch`,
      headers: auth(first.token),
    });
    expect(del.statusCode, del.body).toBe(200);

    // The offer is withdrawn, and the slot cascades to the next watcher at once
    // (it must not stay locked to a user who stopped listening).
    const offerRow = await sql<{ status: string; last_notified_at: string | null }[]>`
      select status, last_notified_at from slot_offers where id = ${offer!.id}`;
    expect(offerRow[0]?.status).toBe('declined');
    expect((await myOffers(first.token)).filter((o) => o.queue_id === queueId)).toHaveLength(0);
    expect((await myOffers(second.token)).filter((o) => o.queue_id === queueId)).toHaveLength(1);

    // A pass must not send another "slot still open" for the removed alert.
    await runFreedSlotPass();
    const after = await sql<{ last_notified_at: string | null }[]>`
      select last_notified_at from slot_offers where id = ${offer!.id}`;
    expect(after[0]?.last_notified_at).toBeNull();
  }, 90000);

  it('never re-pushes a pending offer whose watch is inactive', async () => {
    const queueId = await newQueue('freed-inactive-offer');
    const watcher = await premium(`io-watch-${Date.now()}@attndio.test`);
    const filler = await newCustomer(`io-filler-${Date.now()}@attndio.test`);

    expect(await saveWatch(watcher.token, queueId, at(0), at(4), false, true)).toBe(200);
    const b = await book(filler.token, queueId, at(1), at(1.5));
    await cancel(filler.token, (b.json() as { ticket: { id: string } }).ticket.id);
    await runFreedSlotPass();
    const offer = (await myOffers(watcher.token)).find((o) => o.queue_id === queueId);
    expect(offer).toBeTruthy();

    // Legacy/stale state: the watch went inactive but the offer stayed pending.
    await sql`update slot_watches set active = false where queue_id = ${queueId} and user_id = ${watcher.id}`;
    await sql`update slot_offers set last_notified_at = null where id = ${offer!.id}`;
    await runFreedSlotPass();

    const row = await sql<{ last_notified_at: string | null }[]>`
      select last_notified_at from slot_offers where id = ${offer!.id}`;
    expect(row[0]?.last_notified_at).toBeNull();
  }, 90000);

  it('claim with an override books the chosen slot and still spends the claim', async () => {
    const queueId = await newQueue('freed-override');
    const watcher = await premium(`ovr-${Date.now()}@attndio.test`);
    const filler = await newCustomer(`ovr-fill-${Date.now()}@attndio.test`);

    expect(await saveWatch(watcher.token, queueId, at(0), at(4))).toBe(200);
    const b = await book(filler.token, queueId, at(1), at(1.5));
    expect(b.statusCode, b.body).toBe(200);
    await cancel(filler.token, (b.json() as { ticket: { id: string } }).ticket.id);
    await runFreedSlotPass();

    const offer = (await myOffers(watcher.token)).find((o) => o.queue_id === queueId);
    expect(offer).toBeTruthy();

    // Claim, but override onto the other open slot at(3).
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/offers/${offer!.id}/claim`,
      payload: { slotStart: at(3).toISOString(), slotEnd: at(3.5).toISOString() },
      headers: auth(watcher.token),
    });
    expect(res.statusCode, res.body).toBe(200);

    // Booked at(3), not at(1); the reserved offer is spent and the watch fulfilled.
    const slots = await sql<{ slot_start: string }[]>`
      select slot_start from tickets
      where queue_id = ${queueId} and user_id = ${watcher.id} and status::text = 'waiting'`;
    expect(slots).toHaveLength(1);
    expect(new Date(slots[0].slot_start).toISOString()).toBe(at(3).toISOString());

    const offerRow = await sql<{ status: string }[]>`
      select status from slot_offers where id = ${offer!.id}`;
    expect(offerRow[0].status).toBe('claimed');

    const watchRow = await sql<{ active: boolean; fulfilled_at: string | null }[]>`
      select active, fulfilled_at from slot_watches
      where queue_id = ${queueId} and user_id = ${watcher.id}`;
    expect(watchRow[0].active).toBe(false);
    expect(watchRow[0].fulfilled_at).toBeTruthy();
  }, 90000);

  it('refuses a claim override on a full or reserved slot', async () => {
    const queueId = await newQueue('freed-ovr-guard');
    const first = await premium(`og-first-${Date.now()}@attndio.test`);
    const second = await premium(`og-second-${Date.now()}@attndio.test`);
    const free = await newCustomer(`og-free-${Date.now()}@attndio.test`);
    const holder = await newCustomer(`og-holder-${Date.now()}@attndio.test`);

    expect(await saveWatch(first.token, queueId, at(0), at(4))).toBe(200);
    expect(await saveWatch(second.token, queueId, at(0), at(4))).toBe(200);

    // Free at(1) then at(2): `first` (oldest) gets at(1); `second` gets at(2),
    // since `first` is skipped while it holds a live offer.
    const b1 = await book(free.token, queueId, at(1), at(1.5));
    await cancel(free.token, (b1.json() as { ticket: { id: string } }).ticket.id);
    const b2 = await book(free.token, queueId, at(2), at(2.5));
    await cancel(free.token, (b2.json() as { ticket: { id: string } }).ticket.id);
    await runFreedSlotPass();

    const firstOffer = (await myOffers(first.token)).find((o) => o.queue_id === queueId);
    expect(firstOffer).toBeTruthy();
    expect((await myOffers(second.token)).filter((o) => o.queue_id === queueId)).toHaveLength(1);

    // at(3) held by a third customer → full.
    const held = await book(holder.token, queueId, at(3), at(3.5));
    expect(held.statusCode, held.body).toBe(200);

    const app = await getApp();
    const toReserved = await app.inject({
      method: 'POST',
      url: `/api/offers/${firstOffer!.id}/claim`,
      payload: { slotStart: at(2).toISOString(), slotEnd: at(2.5).toISOString() },
      headers: auth(first.token),
    });
    expect(toReserved.statusCode, toReserved.body).toBe(409);
    expect((toReserved.json() as { error: string }).error).toBe('slot_reserved');

    const toTaken = await app.inject({
      method: 'POST',
      url: `/api/offers/${firstOffer!.id}/claim`,
      payload: { slotStart: at(3).toISOString(), slotEnd: at(3.5).toISOString() },
      headers: auth(first.token),
    });
    expect(toTaken.statusCode, toTaken.body).toBe(409);
    expect((toTaken.json() as { error: string }).error).toBe('slot_taken');

    // The refused overrides left the reserved offer untouched.
    const offerRow = await sql<{ status: string }[]>`
      select status from slot_offers where id = ${firstOffer!.id}`;
    expect(offerRow[0].status).toBe('pending');
  }, 90000);

  it('reports per-day occupancy for the day-granularity picker', async () => {
    const queueId = await newQueue('freed-dayocc');
    const customer = await newCustomer(`dayocc-${Date.now()}@attndio.test`);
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

  it('serves day occupancy anonymously for the public booking grid', async () => {
    const queueId = await newQueue('freed-dayocc-public');
    const customer = await newCustomer(`dayocc-public-${Date.now()}@attndio.test`);
    const booked = await book(customer.token, queueId, at(2), at(2.5));
    expect(booked.statusCode, booked.body).toBe(200);

    const dayStart = new Date(at(2));
    dayStart.setHours(0, 0, 0, 0);
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/queues/${queueId}/day-occupancy`,
      payload: { days: [dayStart.toISOString()] },
    });
    expect(res.statusCode, res.body).toBe(200);
    const days = (res.json() as { days: { day: string; taken: number }[] }).days;
    expect(days).toHaveLength(1);
    expect(days[0].taken).toBe(1);
  }, 60000);

  it('hides and expires watches whose range has passed (old alerts)', async () => {
    const queueId = await newQueue('freed-old');
    const watcher = await premium(`old-${Date.now()}@attndio.test`);
    const past = Date.now() - 3 * 3600_000;
    expect(await saveWatch(watcher.token, queueId, new Date(past), new Date(past + 3600_000))).toBe(
      200,
    );

    // Already entirely in the past: never listed, even before the pass runs.
    const app = await getApp();
    const listed = await app.inject({
      method: 'GET',
      url: '/api/watches',
      headers: auth(watcher.token),
    });
    expect(
      (listed.json() as { watches: { queue_id: string }[] }).watches.filter(
        (w) => w.queue_id === queueId,
      ),
    ).toHaveLength(0);

    const pass = await runFreedSlotPass();
    expect(pass.watchesExpired).toBeGreaterThanOrEqual(1);

    // Expired, so it no longer counts against the monthly quota.
    const after = await app.inject({
      method: 'GET',
      url: '/api/watches',
      headers: auth(watcher.token),
    });
    const body = after.json() as { watches: { queue_id: string }[]; quota: { used: number } };
    expect(body.watches.filter((w) => w.queue_id === queueId)).toHaveLength(0);
    expect(body.quota.used).toBe(0);

    const rows = await sql<{ active: boolean }[]>`
      select active from slot_watches
      where queue_id = ${queueId} and user_id = ${watcher.id}`;
    expect(rows[0]?.active).toBe(false);
  }, 60000);

  it('does not re-alert unless opted in, and repeats while the toggle is on', async () => {
    const queueId = await newQueue('freed-realert');
    const watcher = await premium(`realert-${Date.now()}@attndio.test`);
    const other = await premium(`realert-other-${Date.now()}@attndio.test`);
    const filler = await newCustomer(`realert-filler-${Date.now()}@attndio.test`);

    // Default is opted out.
    expect(await saveWatch(watcher.token, queueId, at(0), at(4))).toBe(200);

    const app = await getApp();
    const loaded = await app.inject({
      method: 'GET',
      url: `/api/queues/${queueId}/slot-watch`,
      headers: auth(watcher.token),
    });
    const watchId = (loaded.json() as { watch: { id: string } }).watch.id;
    expect((loaded.json() as { watch: { re_alert: boolean } }).watch.re_alert).toBe(false);

    const booked = await book(filler.token, queueId, at(2), at(2.5));
    expect(booked.statusCode, booked.body).toBe(200);
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;
    expect((await cancel(filler.token, ticketId)).statusCode).toBe(200);
    await runFreedSlotPass();

    const offer = (await myOffers(watcher.token)).find((o) => o.queue_id === queueId);
    expect(offer).toBeTruthy();
    const offerId = offer!.id;

    // One notification row per offer (re-alerts re-queue it, they do not stack).
    const notifRows = async () => {
      const rows = await sql<{ c: number }[]>`
        select count(*)::int as c from notifications
        where user_id = ${watcher.id} and dedupe_key = ${`freed:${offerId}`}`;
      return rows[0]?.c ?? 0;
    };
    const lastNotified = async () => {
      const rows = await sql<{ last_notified_at: string | null }[]>`
        select last_notified_at from slot_offers where id = ${offerId}`;
      return rows[0]?.last_notified_at ?? null;
    };

    // Opted out: a due pass does not re-alert.
    await sql`update slot_offers set last_notified_at = null where id = ${offerId}`;
    await runFreedSlotPass();
    expect(await lastNotified()).toBeNull();

    // Only the owner may change it.
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/watches/${watchId}`,
          payload: { reAlert: true },
          headers: auth(other.token),
        })
      ).statusCode,
    ).toBe(404);

    // Opt in: the next due pass re-sends the alarm.
    const on = await app.inject({
      method: 'PATCH',
      url: `/api/watches/${watchId}`,
      payload: { reAlert: true },
      headers: auth(watcher.token),
    });
    expect(on.statusCode, on.body).toBe(200);

    await sql`update slot_offers set last_notified_at = null where id = ${offerId}`;
    await runFreedSlotPass();
    expect(await lastNotified()).not.toBeNull();
    // The repeating alarm reuses the one notification row (no tray spam).
    expect(await notifRows()).toBe(1);
  }, 60000);

  it('offers a freed slot in the same transaction as the cancel (no async pass)', async () => {
    const queueId = await newQueue('freed-atomic');
    const watcher = await premium(`atomic-${Date.now()}@attndio.test`);
    const filler = await newCustomer(`atomic-f-${Date.now()}@attndio.test`);

    expect(await saveWatch(watcher.token, queueId, at(0), at(4))).toBe(200);
    const b = await book(filler.token, queueId, at(1), at(1.5));
    expect(b.statusCode, b.body).toBe(200);
    const cancelled = await cancel(
      filler.token,
      (b.json() as { ticket: { id: string } }).ticket.id,
    );
    expect(cancelled.statusCode, cancelled.body).toBe(200);

    // No runFreedSlotPass(): the offer must already exist (same commit).
    const offers = (await myOffers(watcher.token)).filter((o) => o.queue_id === queueId);
    expect(offers).toHaveLength(1);
    expect(new Date(offers[0].slot_start).toISOString()).toBe(at(1).toISOString());

    // …and the release is consumed, so nothing is left for the pass.
    const pending = await sql<{ c: number }[]>`
      select count(*)::int as c from slot_releases
      where queue_id = ${queueId} and processed_at is null`;
    expect(pending[0]?.c).toBe(0);
  }, 90000);

  it('offers a slot freed by a no-show in the same transaction', async () => {
    const queueId = await newQueue('freed-noshow');
    const watcher = await premium(`noshow-${Date.now()}@attndio.test`);
    const filler = await newCustomer(`noshow-f-${Date.now()}@attndio.test`);

    expect(await saveWatch(watcher.token, queueId, at(0), at(4))).toBe(200);
    const b = await book(filler.token, queueId, at(1), at(1.5));
    expect(b.statusCode, b.body).toBe(200);

    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/tickets/${(b.json() as { ticket: { id: string } }).ticket.id}/status`,
      payload: { status: 'no_show' },
      headers: auth(ownerToken),
    });
    expect(res.statusCode, res.body).toBe(200);

    const offers = (await myOffers(watcher.token)).filter((o) => o.queue_id === queueId);
    expect(offers).toHaveLength(1);
    expect(new Date(offers[0].slot_start).toISOString()).toBe(at(1).toISOString());
  }, 90000);

  it('offers the old slot in the same transaction when a claim swaps a ticket', async () => {
    const queueId = await newQueue('freed-swap-atomic');
    const watcher = await premium(`swapa-${Date.now()}@attndio.test`);
    const other = await premium(`swapb-${Date.now()}@attndio.test`);
    const filler = await newCustomer(`swapf-${Date.now()}@attndio.test`);

    // watcher already holds at(0); both watch the range (watcher armed first).
    const held = await book(watcher.token, queueId, at(0), at(0.5));
    expect(held.statusCode, held.body).toBe(200);
    expect(await saveWatch(watcher.token, queueId, at(0), at(4))).toBe(200);
    expect(await saveWatch(other.token, queueId, at(0), at(4))).toBe(200);

    // Free at(2) — the offer to watcher exists immediately.
    const fb = await book(filler.token, queueId, at(2), at(2.5));
    expect(fb.statusCode, fb.body).toBe(200);
    await cancel(filler.token, (fb.json() as { ticket: { id: string } }).ticket.id);
    const offer = (await myOffers(watcher.token)).find((o) => o.queue_id === queueId);
    expect(offer).toBeTruthy();

    // Claiming moves watcher's ticket from at(0) to at(2); at(0) must be offered
    // to the next watcher in the SAME commit (no pass).
    const app = await getApp();
    const claimed = await app.inject({
      method: 'POST',
      url: `/api/offers/${offer!.id}/claim`,
      headers: auth(watcher.token),
    });
    expect(claimed.statusCode, claimed.body).toBe(200);

    const otherOffers = (await myOffers(other.token)).filter((o) => o.queue_id === queueId);
    expect(otherOffers).toHaveLength(1);
    expect(new Date(otherOffers[0].slot_start).toISOString()).toBe(at(0).toISOString());
  }, 90000);
});
