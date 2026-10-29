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
  fixtureToken,
} from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

let ownerId = '';
let ownerToken = '';
let orgId = '';
let bookingQueueId = '';
let attendanceQueueId = '';

const base = Date.now() + 6 * 3600_000;
function at(hours: number): Date {
  return new Date(base + hours * 3600_000);
}

async function newCustomer(email: string): Promise<{ id: string; token: string }> {
  const u = await createUser(email);
  ids.userIds.push(u.id);
  return { id: u.id, token: fixtureToken(u.email) };
}

/** Fresh consumer upgraded to the paid plan (freed_slots granted). */
async function premium(email: string): Promise<{ id: string; token: string }> {
  const user = await newCustomer(email);
  const app = await getApp();
  await selectRegion(user.token);
  const res = await app.inject({
    method: 'POST',
    url: '/api/account/subscription/mock-pay',
    payload: { planId: 'consumer_premium' },
    headers: auth(user.token),
  });
  expect(res.statusCode, res.body).toBe(200);
  return user;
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

async function cancelTicket(token: string, ticketId: string) {
  const app = await getApp();
  return app.inject({
    method: 'POST',
    url: `/api/tickets/${ticketId}/cancel`,
    headers: auth(token),
  });
}

async function createOccurrence(token: string, queueId: string, start: Date, end: Date) {
  const app = await getApp();
  const res = await app.inject({
    method: 'POST',
    url: `/api/attendance/queues/${queueId}/occurrences`,
    payload: { startsAt: start.toISOString(), endsAt: end.toISOString() },
    headers: auth(token),
  });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { occurrence: { id: string } }).occurrence.id;
}

async function rsvp(token: string, occurrenceId: string) {
  const app = await getApp();
  const res = await app.inject({
    method: 'POST',
    url: `/api/attendance/occurrences/${occurrenceId}/rsvp`,
    payload: { rsvpStatus: 'going' },
    headers: auth(token),
  });
  expect(res.statusCode, res.body).toBe(200);
}

async function saveWatch(token: string, queueId: string, from: Date, to: Date) {
  const app = await getApp();
  const res = await app.inject({
    method: 'PUT',
    url: `/api/queues/${queueId}/slot-watch`,
    payload: { rangeStart: from.toISOString(), rangeEnd: to.toISOString() },
    headers: auth(token),
  });
  expect(res.statusCode, res.body).toBe(200);
}

type Place = {
  id: string;
  kind: string;
  sourceId: string;
  queueId: string;
  title: string;
  status: string;
  archived: boolean;
  offer: { id: string } | null;
  actions: string[];
  occurrenceId: string | null;
  assignmentId: string | null;
};

async function places(token: string): Promise<Place[]> {
  const app = await getApp();
  const res = await app.inject({ method: 'GET', url: '/api/me/places', headers: auth(token) });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { places: Place[] }).places;
}

describe('my places (J5)', () => {
  beforeAll(async () => {
    await getApp();
    const owner = await createUser(`owner-places-${Date.now()}@attndio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = fixtureToken(owner.email);
    orgId = await createOrg(ownerToken, `org-places-${Date.now()}`);
    ids.orgIds.push(orgId);
    const booking = await createQueue(orgId, ownerId, { mode: 'booking', name: 'places-booking' });
    bookingQueueId = booking.id;
    ids.queueIds.push(booking.id);
    const attendance = await createQueue(orgId, ownerId, {
      mode: 'attendance',
      name: 'places-event',
    });
    attendanceQueueId = attendance.id;
    ids.queueIds.push(attendance.id);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('requires authentication', async () => {
    const app = await getApp();
    const res = await app.inject({ method: 'GET', url: '/api/me/places' });
    expect(res.statusCode).toBe(401);
  });

  it('aggregates bookings, events and watches as separate entries', async () => {
    const customer = await premium(`places-cust-${Date.now()}@attndio.test`);

    // Archived booking (cancelled; terminal status → archived) …
    const past = await book(customer.token, bookingQueueId, at(6), at(6.5));
    expect(past.statusCode, past.body).toBe(200);
    const pastId = (past.json() as { ticket: { id: string } }).ticket.id;
    expect((await cancelTicket(customer.token, pastId)).statusCode).toBe(200);

    // … and an active future booking.
    const active = await book(customer.token, bookingQueueId, at(3), at(3.5));
    expect(active.statusCode, active.body).toBe(200);
    const activeId = (active.json() as { ticket: { id: string } }).ticket.id;

    // An upcoming event RSVP.
    const occurrenceId = await createOccurrence(ownerToken, attendanceQueueId, at(20), at(21));
    await rsvp(customer.token, occurrenceId);

    // A freed-slot alert on the same queue as the active booking.
    await saveWatch(customer.token, bookingQueueId, at(0), at(4));

    const list = await places(customer.token);
    const booking = list.find((p) => p.kind === 'booking' && p.sourceId === activeId);
    const archivedBooking = list.find((p) => p.kind === 'booking' && p.sourceId === pastId);
    const event = list.find((p) => p.kind === 'event');
    const watch = list.find((p) => p.kind === 'watch');

    expect(booking).toBeTruthy();
    expect(booking!.archived).toBe(false);
    expect(booking!.status).toBe('waiting');
    expect(booking!.actions).toEqual(['cancel']);
    expect(booking!.title).toBe('places-booking');

    expect(event).toBeTruthy();
    expect(event!.occurrenceId).toBe(occurrenceId);
    expect(event!.actions).toEqual(['cancel']);

    expect(watch).toBeTruthy();
    expect(watch!.status).toBe('waiting');
    expect(watch!.actions).toEqual(['manage', 'cancel']);

    // Identity is never merged: the booking and the watch for the same queue are
    // two separate entries.
    expect(booking!.queueId).toBe(watch!.queueId);
    expect(booking!.id).not.toBe(watch!.id);

    // Archived bookings are flagged and pushed to the tail of the list.
    expect(archivedBooking).toBeTruthy();
    expect(archivedBooking!.archived).toBe(true);
    expect(archivedBooking!.status).toBe('cancelled');
    expect(archivedBooking!.actions).toEqual([]);
    expect(list.indexOf(archivedBooking!)).toBeGreaterThan(list.indexOf(watch!));

    // Ordering: the upcoming booking (group 1) precedes the watch (group 2).
    expect(list.indexOf(booking!)).toBeLessThan(list.indexOf(watch!));
  }, 60000);

  it('ranks a live freed-slot offer first and exposes claim/manage', async () => {
    // A dedicated queue so the earlier test's active booking can't occupy a slot.
    const queue = await createQueue(orgId, ownerId, { mode: 'booking', name: 'places-offer' });
    ids.queueIds.push(queue.id);
    const queueId = queue.id;

    const watcher = await premium(`places-watch-${Date.now()}@attndio.test`);
    const filler = await newCustomer(`places-filler-${Date.now()}@attndio.test`);

    await saveWatch(watcher.token, queueId, at(0), at(4));
    // The watcher also holds a regular booking, so the offer must outrank it.
    const held = await book(watcher.token, queueId, at(3), at(3.5));
    expect(held.statusCode, held.body).toBe(200);

    // Free a slot inside the watch range → an offer goes to the watcher (same tx).
    const freed = await book(filler.token, queueId, at(1), at(1.5));
    expect(freed.statusCode, freed.body).toBe(200);
    const freedId = (freed.json() as { ticket: { id: string } }).ticket.id;
    expect((await cancelTicket(filler.token, freedId)).statusCode).toBe(200);

    const list = await places(watcher.token);
    const watch = list.find((p) => p.kind === 'watch');
    expect(watch).toBeTruthy();
    expect(watch!.offer).toBeTruthy();
    expect(watch!.status).toBe('ready');
    expect(watch!.actions).toEqual(['claim', 'manage']);
    // The urgent offer is the first entry, ahead of the booking.
    expect(list[0].kind).toBe('watch');
    expect(list[0].offer).toBeTruthy();
  }, 90000);
});
