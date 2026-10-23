import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
  fixtureToken,
} from './helpers';
import { sql } from '../src/db';

/**
 * Lifecycle notifications (organizer cancel / waitlist promotion). Every flow
 * writes an outbox row (idempotent by dedupe_key) and dispatches immediately;
 * with EMAIL_PROVIDER=none and no device token the dispatch marks the row
 * 'skipped' — the row itself is the observable contract.
 */

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

async function freshUser(
  prefix: string,
  isOwner = false,
): Promise<{ id: string; token: string; email: string }> {
  const email = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@attndio.test`;
  const user = await createUser(email, { isOwner });
  ids.userIds.push(user.id);
  return { id: user.id, token: fixtureToken(email), email };
}

async function createOccurrence(
  ownerToken: string,
  queueId: string,
  capacity: number,
): Promise<string> {
  const app = await getApp();
  const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const endsAt = new Date(startsAt.getTime() + 2 * 60 * 60 * 1000);
  const res = await app.inject({
    method: 'POST',
    url: `/api/attendance/queues/${queueId}/occurrences`,
    headers: auth(ownerToken),
    payload: { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), capacity },
  });
  expect(res.statusCode).toBe(200);
  return (res.json() as { occurrence: { id: string } }).occurrence.id;
}

async function rsvp(
  occurrenceId: string,
  token: string,
): Promise<{ registration: { id: string; rsvpStatus: string } }> {
  const app = await getApp();
  const res = await app.inject({
    method: 'POST',
    url: `/api/attendance/occurrences/${occurrenceId}/rsvp`,
    headers: auth(token),
    payload: { rsvpStatus: 'going' },
  });
  expect(res.statusCode).toBe(200);
  return res.json() as { registration: { id: string; rsvpStatus: string } };
}

describe('lifecycle notifications', () => {
  let owner: { id: string; token: string; email: string };
  let attendeeA: { id: string; token: string; email: string };
  let attendeeB: { id: string; token: string; email: string };
  let attendanceQueueId = '';
  let bookingQueueId = '';

  beforeAll(async () => {
    await getApp();
    owner = await freshUser('lifecycle-owner', true);
    attendeeA = await freshUser('lifecycle-a');
    attendeeB = await freshUser('lifecycle-b');
    const orgId = await createOrg(owner.token, `lifecycle-org-${Date.now()}`);
    ids.orgIds.push(orgId);
    const attendance = await createQueue(orgId, owner.id, {
      mode: 'attendance',
      name: 'lifecycle-event',
    });
    const booking = await createQueue(orgId, owner.id, {
      mode: 'booking',
      name: 'lifecycle-booking',
    });
    attendanceQueueId = attendance.id;
    bookingQueueId = booking.id;
    ids.queueIds.push(attendanceQueueId, bookingQueueId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('notifies the waitlisted account when a spot frees up', async () => {
    const occurrenceId = await createOccurrence(owner.token, attendanceQueueId, 1);
    const first = await rsvp(occurrenceId, attendeeA.token);
    expect(first.registration.rsvpStatus).toBe('going');
    const second = await rsvp(occurrenceId, attendeeB.token);
    expect(second.registration.rsvpStatus).toBe('waitlisted');

    const app = await getApp();
    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/attendance/registrations/${first.registration.id}/cancel`,
      headers: auth(attendeeA.token),
    });
    expect(cancelled.statusCode).toBe(200);
    expect((cancelled.json() as { promoted: { id: string } | null }).promoted?.id).toBe(
      second.registration.id,
    );

    const rows = await sql<
      { user_id: string; type: string; dedupe_key: string; content: string }[]
    >`
      select user_id, type, dedupe_key, content from notifications
      where type = 'waitlist_promoted' and user_id = ${attendeeB.id}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].dedupe_key).toContain(`:${second.registration.id}:`);
    // Content is rendered by the durable worker; the intent exists before
    // returning even when the provider is down or no worker is running.
    expect(rows[0].content).toBeNull();

    // Cancelling again is idempotent: no duplicate notification.
    const again = await app.inject({
      method: 'POST',
      url: `/api/attendance/registrations/${first.registration.id}/cancel`,
      headers: auth(attendeeA.token),
    });
    expect(again.statusCode).toBe(200);
    const after = await sql`select 1 from notifications where type = 'waitlist_promoted'
        and attendance_registration_id = ${second.registration.id}`;
    expect(after).toHaveLength(1);
  });

  it('notifies every active registrant when the organizer calls off a date', async () => {
    const occurrenceId = await createOccurrence(owner.token, attendanceQueueId, 2);
    await rsvp(occurrenceId, attendeeA.token);
    await rsvp(occurrenceId, attendeeB.token);

    const app = await getApp();
    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/cancel`,
      headers: auth(owner.token),
    });
    expect(cancelled.statusCode).toBe(200);
    expect((cancelled.json() as { occurrence: { status: string } }).occurrence.status).toBe(
      'cancelled',
    );

    const rows = await sql<{ user_id: string; type: string; content: string }[]>`
      select user_id, type, content from notifications
      where type = 'occurrence_cancelled' and dedupe_key like ${`occurrence_cancelled:${occurrenceId}:%`}`;
    expect(rows.map((r) => r.user_id).sort()).toEqual([attendeeA.id, attendeeB.id].sort());
    expect(rows[0].content).toBeNull();
  });

  it('notifies the ticket owner when staff cancel their booking (not on self-cancel)', async () => {
    const app = await getApp();
    const booked = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: bookingQueueId },
      headers: auth(attendeeA.token),
    });
    expect(booked.statusCode).toBe(200);
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;

    const staffCancel = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/cancel`,
      headers: auth(owner.token),
    });
    expect(staffCancel.statusCode).toBe(200);

    const rows = await sql<{ user_id: string; type: string; content: string; ticket_id: string }[]>`
      select user_id, type, content, ticket_id from notifications
      where type = 'ticket_cancelled' and ticket_id = ${ticketId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].user_id).toBe(attendeeA.id);
    expect(rows[0].content).toContain('lifecycle-booking');

    // Self-cancel stays silent: the customer did it themselves.
    const own = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: bookingQueueId },
      headers: auth(attendeeA.token),
    });
    const ownTicketId = (own.json() as { ticket: { id: string } }).ticket.id;
    const selfCancel = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ownTicketId}/cancel`,
      headers: auth(attendeeA.token),
    });
    expect(selfCancel.statusCode).toBe(200);
    const silent = await sql`select 1 from notifications where ticket_id = ${ownTicketId}`;
    expect(silent).toHaveLength(0);
  });

  it('does not notify staff who cancel their own booking', async () => {
    const app = await getApp();
    // The owner books in their own queue, then cancels it as staff — no
    // notification should be written for a cancellation they performed.
    const booked = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: bookingQueueId },
      headers: auth(owner.token),
    });
    expect(booked.statusCode).toBe(200);
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;

    const staffCancel = await app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/status`,
      headers: auth(owner.token),
      payload: { status: 'cancelled' },
    });
    expect(staffCancel.statusCode).toBe(200);

    const rows = await sql`select 1 from notifications where ticket_id = ${ticketId}`;
    expect(rows).toHaveLength(0);
  });
  it('accepts one concurrent date cancellation and rejects the duplicate', async () => {
    const occurrenceId = await createOccurrence(owner.token, attendanceQueueId, 2);
    await rsvp(occurrenceId, attendeeA.token);
    const app = await getApp();
    const responses = await Promise.all(
      [0, 1].map(() =>
        app.inject({
          method: 'POST',
          url: `/api/attendance/occurrences/${occurrenceId}/cancel`,
          headers: auth(owner.token),
        }),
      ),
    );
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    expect(
      await sql`select id from notifications where type = 'occurrence_cancelled'
        and attendance_occurrence_id = ${occurrenceId} and user_id = ${attendeeA.id}`,
    ).toHaveLength(1);
  });

  it('notifies on the staff status route and deduplicates repeated requests', async () => {
    const app = await getApp();
    const booked = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: bookingQueueId },
      headers: auth(attendeeA.token),
    });
    expect(booked.statusCode).toBe(200);
    const ticketId = (booked.json() as { ticket: { id: string } }).ticket.id;
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await app.inject({
        method: 'POST',
        url: `/api/tickets/${ticketId}/status`,
        payload: { status: 'cancelled' },
        headers: auth(owner.token),
      });
      expect(response.statusCode).toBe(200);
    }
    expect(
      await sql`select id from notifications where ticket_id = ${ticketId} and type = 'ticket_cancelled'`,
    ).toHaveLength(1);
  });
});
