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

async function freshUser(prefix: string): Promise<{ id: string; token: string }> {
  const u = await createUser(
    `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@attndio.test`,
  );
  ids.userIds.push(u.id);
  return { id: u.id, token: fixtureToken(u.email) };
}

describe('tickets', () => {
  let ownerToken = '';
  let strangerToken = '';
  let freeQueueId = '';
  let paidQueueId = '';
  let closedQueueId = '';
  let rsvpQueueId = '';

  beforeAll(async () => {
    await getApp();
    const owner = await createUser(`owner-t-${Date.now()}@attndio.test`, { isOwner: true });
    const stranger = await createUser(`stranger-t-${Date.now()}@attndio.test`);
    ids.userIds.push(owner.id, stranger.id);
    ownerToken = fixtureToken(owner.email);
    strangerToken = fixtureToken(stranger.email);
    const orgId = await createOrg(ownerToken, `org-t-${Date.now()}`);
    ids.orgIds.push(orgId);
    const free = await createQueue(orgId, owner.id, { mode: 'queue', name: 't-free' });
    const paid = await createQueue(orgId, owner.id, {
      mode: 'booking',
      name: 't-paid',
      isPaid: true,
      price: 25,
      currency: 'USD',
    });
    const closed = await createQueue(orgId, owner.id, {
      mode: 'queue',
      name: 't-closed',
      status: 'closed',
    });
    const rsvp = await createQueue(orgId, owner.id, { mode: 'attendance', name: 't-rsvp' });
    freeQueueId = free.id;
    paidQueueId = paid.id;
    closedQueueId = closed.id;
    rsvpQueueId = rsvp.id;
    ids.queueIds.push(freeQueueId, paidQueueId, closedQueueId, rsvpQueueId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('book requires auth', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: freeQueueId },
    });
    expect(res.statusCode).toBe(401);
  });

  it('book rejects missing queueId', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: {},
      headers: auth(ownerToken),
    });
    expect(res.statusCode).toBe(400);
  });

  it('book on closed queue is 400', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: closedQueueId },
      headers: auth(strangerToken),
    });
    expect(res.statusCode).toBe(400);
  });

  it('book on a paid queue works without payment (price is informational)', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: paidQueueId },
      headers: auth(strangerToken),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ticket: { id: string; payment_status: string } };
    expect(body.ticket.payment_status).not.toBe('paid');
  });

  it('book on an attendance queue is refused (RSVP only)', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: rsvpQueueId },
      headers: auth(strangerToken),
    });
    expect(res.statusCode).toBe(409);
    expect((res.json() as { code: string }).code).toBe('wrong_mode');
  });

  it('book free queue creates a waiting ticket with position', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: freeQueueId },
      headers: auth(strangerToken),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      ticket: { id: string; status: string; position: number; ticket_number: string };
    };
    expect(body.ticket.status).toBe('waiting');
    expect(body.ticket.position).toBeGreaterThanOrEqual(1);
    expect(body.ticket.ticket_number).toMatch(/^TKT-/);

    const dup = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: freeQueueId },
      headers: auth(strangerToken),
    });
    expect(dup.statusCode).toBe(409);
  });

  it('cancel own ticket works; stranger is forbidden', async () => {
    const app = await getApp();
    const booker = await freshUser('canceler');
    const booked = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: freeQueueId },
      headers: auth(booker.token),
    });
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;

    const forbidden = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/cancel`,
      headers: auth(strangerToken),
    });
    expect(forbidden.statusCode).toBe(403);

    const ok = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/cancel`,
      headers: auth(booker.token),
    });
    expect(ok.statusCode).toBe(200);
  });

  it('status update requires staff and valid status', async () => {
    const app = await getApp();
    const booker = await freshUser('stu');
    const booked = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: freeQueueId },
      headers: auth(booker.token),
    });
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;

    const nonStaff = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/status`,
      payload: { status: 'called' },
      headers: auth(booker.token),
    });
    expect(nonStaff.statusCode).toBe(403);

    const invalid = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/status`,
      payload: { status: 'nope' },
      headers: auth(ownerToken),
    });
    expect(invalid.statusCode).toBe(400);

    const offShift = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/status`,
      payload: { status: 'called' },
      headers: auth(ownerToken),
    });
    expect(offShift.statusCode).toBe(409);
    expect(offShift.json().error).toBe('shift_required');
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/queues/${freeQueueId}/operations/shift`,
          payload: { action: 'start' },
          headers: auth(ownerToken),
        })
      ).statusCode,
    ).toBe(200);
    const ok = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/status`,
      payload: { status: 'called' },
      headers: auth(ownerToken),
    });
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as { ticket: { status: string } }).ticket.status).toBe('called');
  });

  it('verify rejects non-staff, wrong code, and accepts the right code', async () => {
    const app = await getApp();
    const booker = await freshUser('verifier');
    const booked = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: freeQueueId },
      headers: auth(booker.token),
    });
    const ticket = (booked.json() as { ticket: { id: string; confirmation_code: string } }).ticket;

    const nonStaff = await app.inject({
      method: 'POST',
      url: '/api/tickets/verify',
      payload: { queueId: freeQueueId, code: ticket.confirmation_code },
      headers: auth(booker.token),
    });
    expect(nonStaff.statusCode).toBe(403);

    const wrong = await app.inject({
      method: 'POST',
      url: '/api/tickets/verify',
      payload: { queueId: freeQueueId, code: '0000' },
      headers: auth(ownerToken),
    });
    expect(wrong.statusCode).toBeGreaterThanOrEqual(400);

    const ok = await app.inject({
      method: 'POST',
      url: '/api/tickets/verify',
      payload: { queueId: freeQueueId, code: ticket.confirmation_code },
      headers: auth(ownerToken),
    });
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as { ticket: { id: string } }).ticket.id).toBe(ticket.id);
  });

  it('queue staff can change the monitor theme; outsiders and invalid values are refused', async () => {
    const app = await getApp();
    const ok = await app.inject({
      method: 'PATCH',
      url: `/api/queues/${freeQueueId}/monitor-theme`,
      payload: { monitorTheme: 'dark' },
      headers: auth(ownerToken),
    });
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as { monitor_theme: string }).monitor_theme).toBe('dark');
    const [row] = await sql<{ monitor_theme: string }[]>`
      select monitor_theme from queues where id = ${freeQueueId}`;
    expect(row.monitor_theme).toBe('dark');

    const invalid = await app.inject({
      method: 'PATCH',
      url: `/api/queues/${freeQueueId}/monitor-theme`,
      payload: { monitorTheme: 'sepia' },
      headers: auth(ownerToken),
    });
    expect(invalid.statusCode).toBe(400);

    const forbidden = await app.inject({
      method: 'PATCH',
      url: `/api/queues/${freeQueueId}/monitor-theme`,
      payload: { monitorTheme: 'light' },
      headers: auth(strangerToken),
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('walkin requires staff', async () => {
    const app = await getApp();
    const walkee = await freshUser('walkee');
    const res = await app.inject({
      method: 'POST',
      url: '/api/tickets/walkin',
      payload: { queueId: freeQueueId, userId: walkee.id, assignmentId: null },
      headers: auth(strangerToken),
    });
    expect(res.statusCode).toBe(403);
  });

  it('walkin without a customer account works repeatedly for the same staff', async () => {
    const app = await getApp();
    const first = await app.inject({
      method: 'POST',
      url: '/api/tickets/walkin',
      payload: { queueId: freeQueueId, assignmentId: null },
      headers: auth(ownerToken),
    });
    expect(first.statusCode).toBe(200);
    expect((first.json() as { ticket: { user_id: string | null } }).ticket.user_id).toBeNull();

    // The same staff member must be able to issue the next walk-in ticket too.
    const second = await app.inject({
      method: 'POST',
      url: '/api/tickets/walkin',
      payload: { queueId: freeQueueId, assignmentId: null },
      headers: auth(ownerToken),
    });
    expect(second.statusCode).toBe(200);
    expect((second.json() as { ticket: { user_id: string | null } }).ticket.user_id).toBeNull();
  });

  it('extend deadline: bad minutes 400, owner ok, ticket owner ok', async () => {
    const app = await getApp();
    const booker = await freshUser('extender');
    const booked = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: freeQueueId },
      headers: auth(booker.token),
    });
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;

    const bad = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/extend`,
      payload: { minutes: -5 },
      headers: auth(ownerToken),
    });
    expect(bad.statusCode).toBe(400);

    const ownerOfTicket = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/extend`,
      payload: { minutes: 30 },
      headers: auth(booker.token),
    });
    expect(ownerOfTicket.statusCode).toBe(200);

    const ok = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/extend`,
      payload: { minutes: 30 },
      headers: auth(ownerToken),
    });
    expect(ok.statusCode).toBe(200);
  });

  it('redirect requires staff, validates the service, and moves the ticket', async () => {
    const app = await getApp();
    const [service] = await sql<{ id: string }[]>`
      select id from queue_assignments where queue_id = ${paidQueueId} order by sort_order limit 1`;
    const booker = await freshUser('redirect');
    const booked = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: paidQueueId },
      headers: auth(booker.token),
    });
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;

    const anon = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/redirect`,
      payload: { assignmentId: service.id },
    });
    expect(anon.statusCode).toBe(401);

    const nonStaff = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/redirect`,
      payload: { assignmentId: service.id },
      headers: auth(booker.token),
    });
    expect(nonStaff.statusCode).toBe(403);

    const unknown = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/redirect`,
      payload: { assignmentId: '00000000-0000-0000-0000-000000000001' },
      headers: auth(ownerToken),
    });
    expect(unknown.statusCode).toBe(400);

    const ok = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/redirect`,
      payload: { assignmentId: service.id },
      headers: auth(ownerToken),
    });
    expect(ok.statusCode, ok.body).toBe(200);
    const body = ok.json() as { ticket: { assignment_id: string } };
    expect(body.ticket.assignment_id).toBe(service.id);
  });

  it('redirect refuses a terminal ticket', async () => {
    const app = await getApp();
    const [service] = await sql<{ id: string }[]>`
      select id from queue_assignments where queue_id = ${paidQueueId} order by sort_order limit 1`;
    const booker = await freshUser('redirect-done');
    const booked = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: paidQueueId },
      headers: auth(booker.token),
    });
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;
    const done = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/status`,
      payload: { status: 'completed' },
      headers: auth(ownerToken),
    });
    expect(done.statusCode).toBe(200);

    const res = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/redirect`,
      payload: { assignmentId: service.id },
      headers: auth(ownerToken),
    });
    expect(res.statusCode).toBe(409);
  });
});
