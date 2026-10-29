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
import { sql } from '../src/db';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

let ownerId = '';
let ownerToken = '';
let orgId = '';

const base = Date.now() + 6 * 3600_000;
function at(hours: number): Date {
  return new Date(base + hours * 3600_000);
}

/** Fresh account upgraded to the Pro consumer plan. */
async function pro(email: string): Promise<{ id: string; token: string }> {
  const u = await createUser(email);
  ids.userIds.push(u.id);
  const token = fixtureToken(u.email);
  const app = await getApp();
  await selectRegion(token);
  const res = await app.inject({
    method: 'POST',
    url: '/api/account/subscription/mock-pay',
    payload: { planId: 'consumer_pro' },
    headers: auth(token),
  });
  expect(res.statusCode, res.body).toBe(200);
  return { id: u.id, token };
}

async function free(email: string): Promise<{ id: string; token: string }> {
  const u = await createUser(email);
  ids.userIds.push(u.id);
  return { id: u.id, token: fixtureToken(u.email) };
}

async function newQueue(name: string): Promise<string> {
  const q = await createQueue(orgId, ownerId, { mode: 'booking', name });
  ids.queueIds.push(q.id);
  return q.id;
}

async function createClient(token: string, name: string): Promise<string> {
  const app = await getApp();
  const res = await app.inject({
    method: 'POST',
    url: '/api/clients',
    payload: { name },
    headers: auth(token),
  });
  expect(res.statusCode, res.body).toBe(201);
  return (res.json() as { client: { id: string } }).client.id;
}

async function book(token: string, queueId: string, start: Date, end: Date, clientId?: string) {
  const app = await getApp();
  return app.inject({
    method: 'POST',
    url: '/api/tickets/book',
    payload: {
      queueId,
      slotStart: start.toISOString(),
      slotEnd: end.toISOString(),
      clientId: clientId ?? null,
    },
    headers: auth(token),
  });
}

describe('pro workspace — clients + book-for-client (J4)', () => {
  beforeAll(async () => {
    await getApp();
    const owner = await createUser(`owner-pro-${Date.now()}@attndio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = fixtureToken(owner.email);
    orgId = await createOrg(ownerToken, `org-pro-${Date.now()}`);
    ids.orgIds.push(orgId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('gates the client list behind the Pro plan', async () => {
    const u = await free(`pro-free-${Date.now()}@attndio.test`);
    const app = await getApp();
    const res = await app.inject({ method: 'GET', url: '/api/clients', headers: auth(u.token) });
    expect(res.statusCode, res.body).toBe(403);
    expect((res.json() as { error: string }).error).toBe('upgrade_required');
  });

  it('creates, lists, updates and deletes a client', async () => {
    const u = await pro(`pro-crud-${Date.now()}@attndio.test`);
    const app = await getApp();

    const clientId = await createClient(u.token, 'Alice Driver');

    const listed = await app.inject({ method: 'GET', url: '/api/clients', headers: auth(u.token) });
    expect(listed.statusCode, listed.body).toBe(200);
    expect((listed.json() as { clients: unknown[] }).clients).toHaveLength(1);

    const bad = await app.inject({
      method: 'POST',
      url: '/api/clients',
      payload: { name: '   ' },
      headers: auth(u.token),
    });
    expect(bad.statusCode).toBe(400);

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/clients/${clientId}`,
      payload: { phone: '+374 00 000000', note: 'prefers mornings' },
      headers: auth(u.token),
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect((patched.json() as { client: { phone: string } }).client.phone).toBe('+374 00 000000');

    const del = await app.inject({
      method: 'DELETE',
      url: `/api/clients/${clientId}`,
      headers: auth(u.token),
    });
    expect(del.statusCode, del.body).toBe(200);
    const after = await app.inject({ method: 'GET', url: '/api/clients', headers: auth(u.token) });
    expect((after.json() as { clients: unknown[] }).clients).toHaveLength(0);
  });

  it('refuses booking for a client without the Pro plan', async () => {
    const u = await free(`pro-book-gate-${Date.now()}@attndio.test`);
    const queueId = await newQueue('pro-gate');
    const res = await book(u.token, queueId, at(0), at(0.5), '00000000-0000-0000-0000-000000000000');
    expect(res.statusCode, res.body).toBe(403);
    expect((res.json() as { error: string }).error).toBe('upgrade_required');
  });

  it('books one active ticket per client and allows several clients at once', async () => {
    const queueId = await newQueue('pro-book');
    const u = await pro(`pro-book-${Date.now()}@attndio.test`);
    const a = await createClient(u.token, 'Client A');
    const b = await createClient(u.token, 'Client B');

    // Two different clients may hold a slot each in the same queue.
    expect((await book(u.token, queueId, at(0), at(0.5), a)).statusCode).toBe(200);
    expect((await book(u.token, queueId, at(1), at(1.5), b)).statusCode).toBe(200);

    // The same client may not double-book the queue…
    const dup = await book(u.token, queueId, at(2), at(2.5), a);
    expect(dup.statusCode, dup.body).toBe(409);
    expect((dup.json() as { code?: string }).code).toBe('active_ticket');

    // …and the pro may still book for themselves (client null).
    expect((await book(u.token, queueId, at(3), at(3.5))).statusCode).toBe(200);
  });

  it('rejects a client that belongs to another account', async () => {
    const queueId = await newQueue('pro-foreign');
    const a = await pro(`pro-foreign-a-${Date.now()}@attndio.test`);
    const b = await pro(`pro-foreign-b-${Date.now()}@attndio.test`);
    const bClient = await createClient(b.token, 'Not Yours');

    const res = await book(a.token, queueId, at(0), at(0.5), bClient);
    expect(res.statusCode, res.body).toBe(400);
    expect((res.json() as { error: string }).error).toBe('client_not_found');
  });

  it('toggles the off-platform paid note on the ticket owner only', async () => {
    const queueId = await newQueue('pro-paid');
    const u = await pro(`pro-paid-${Date.now()}@attndio.test`);
    const clientId = await createClient(u.token, 'Paying Client');
    const booked = await book(u.token, queueId, at(0), at(0.5), clientId);
    expect(booked.statusCode, booked.body).toBe(200);
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;

    const app = await getApp();
    const set = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/client-paid`,
      payload: { paid: true },
      headers: auth(u.token),
    });
    expect(set.statusCode, set.body).toBe(200);

    const rows = await sql<{ client_paid: boolean }[]>`
      select client_paid from tickets where id = ${ticketId}`;
    expect(rows[0].client_paid).toBe(true);

    // Someone else cannot touch the note.
    const other = await free(`pro-paid-other-${Date.now()}@attndio.test`);
    const denied = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/client-paid`,
      payload: { paid: false },
      headers: auth(other.token),
    });
    expect(denied.statusCode).toBe(404);
  });

  it('returns a client with their bookings and exports them as CSV', async () => {
    const queueId = await newQueue('pro-export');
    const u = await pro(`pro-export-${Date.now()}@attndio.test`);
    const clientId = await createClient(u.token, 'Export Client');
    expect((await book(u.token, queueId, at(0), at(0.5), clientId)).statusCode).toBe(200);

    // A formula-like client name must be neutralised in the CSV (no injection).
    const evilId = await createClient(u.token, '=HYPERLINK("http://evil")');
    expect((await book(u.token, queueId, at(1), at(1.5), evilId)).statusCode).toBe(200);

    const app = await getApp();
    const detail = await app.inject({
      method: 'GET',
      url: `/api/clients/${clientId}`,
      headers: auth(u.token),
    });
    expect(detail.statusCode, detail.body).toBe(200);
    const body = detail.json() as { client: { name: string }; tickets: unknown[] };
    expect(body.client.name).toBe('Export Client');
    expect(body.tickets).toHaveLength(1);

    const csv = await app.inject({
      method: 'GET',
      url: '/api/clients/export',
      headers: auth(u.token),
    });
    expect(csv.statusCode, csv.body).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body).toContain('Export Client');
    expect(csv.body).toContain("'=HYPERLINK");

    const denied = await free(`pro-export-free-${Date.now()}@attndio.test`);
    const gated = await app.inject({
      method: 'GET',
      url: '/api/clients/export',
      headers: auth(denied.token),
    });
    expect(gated.statusCode).toBe(403);
  });
});
