import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHmac } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import { dispatchWebhookPending } from '../src/lib/webhooks';
import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
} from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

type Captured = { url: string; headers: Record<string, string | string[] | undefined>; body: string };

let server: Server;
let hookUrl = '';
let captured: Captured[] = [];
let responseStatus = 200;

function resetCapture(): void {
  captured = [];
}

async function waitFor<T>(probe: () => Promise<T | null>, timeoutMs = 6000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await probe();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 75));
  }
  throw new Error('timed out waiting for condition');
}

describe('signed webhook delivery', () => {
  let ownerToken = '';
  let otherToken = '';
  let bookingQueueId = '';
  let occurrenceId = '';
  let endpointId = '';
  let secret = '';
  let guest: {
    registration: { id: string };
    recoveryCode: string;
    manageToken: string;
  };
  let ticketId = '';

  const post = async (path: string, token: string | null, body: Record<string, unknown>) =>
    (await getApp()).inject({
      method: 'POST',
      url: path,
      payload: body,
      headers: token ? auth(token) : {},
    });

  const get = async (path: string, token: string) =>
    (await getApp()).inject({ method: 'GET', url: path, headers: auth(token) });

  beforeAll(async () => {
    server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => {
        body += chunk;
      });
      request.on('end', () => {
        captured.push({ url: request.url ?? '', headers: request.headers, body });
        response.statusCode = responseStatus;
        response.end('ok');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    hookUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;

    const suffix = Date.now();
    const owner = await createUser(`webhook-owner-${suffix}@attndio.test`, { isOwner: true });
    const other = await createUser(`webhook-other-${suffix}@attndio.test`, { isOwner: true });
    ids.userIds.push(owner.id, other.id);
    ownerToken = owner.token;
    otherToken = other.token;
    await sql`update account_subscriptions set plan_id = 'premium'
      where owner_id = any(${[owner.id, other.id]}) and kind = 'owner'`;
    const orgId = await createOrg(ownerToken, `Webhook org ${suffix}`);
    ids.orgIds.push(orgId);
    const attendance = await createQueue(orgId, owner.id, {
      mode: 'attendance',
      name: 'Webhook event',
    });
    bookingQueueId = (
      await createQueue(orgId, owner.id, { name: 'Webhook booking' })
    ).id;
    ids.queueIds.push(attendance.id, bookingQueueId);
    const [occurrence] = await sql<{ id: string }[]>`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, status, capacity)
      values (${attendance.id}, ${new Date(Date.now() + 86_400_000).toISOString()},
        ${new Date(Date.now() + 90_000_000).toISOString()}, 'active', 10)
      returning id`;
    occurrenceId = occurrence.id;

    const created = await post('/api/webhooks', ownerToken, {
      url: hookUrl,
      description: 'CRM',
      events: [
        'attendance.registered',
        'attendance.checked_in',
        'booking.created',
        'booking.cancelled',
        'waitlist.slot_filled',
      ],
    });
    expect(created.statusCode, created.body).toBe(200);
    endpointId = created.json().endpoint.id;
    secret = created.json().secret;
    expect(typeof secret).toBe('string');
    expect(secret.length).toBeGreaterThan(30);

    const rsvp = await post(`/api/attendance/occurrences/${occurrenceId}/rsvp`, null, {
      firstName: 'Webhook',
      lastName: 'Guest',
      email: `webhook-guest-${suffix}@attndio.test`,
      rsvpStatus: 'going',
    });
    expect(rsvp.statusCode, rsvp.body).toBe(200);
    guest = rsvp.json();
  });

  afterAll(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await cleanupFixture(ids);
    await closeApp();
  });

  it('creates an endpoint, hides its secret after creation and rejects other accounts', async () => {
    const list = await get('/api/webhooks', ownerToken);
    expect(list.statusCode, list.body).toBe(200);
    expect(list.body).not.toContain(secret);
    expect(list.json().endpoints[0]).toMatchObject({
      id: endpointId,
      url: hookUrl,
      status: 'active',
    });

    const foreignDelete = await (
      await getApp()
    ).inject({
      method: 'DELETE',
      url: `/api/webhooks/${endpointId}`,
      headers: auth(otherToken),
    });
    expect(foreignDelete.statusCode).toBe(404);

    const foreignInvite = await post('/api/webhooks', otherToken, {
      url: hookUrl,
      events: ['attendance.registered'],
    });
    expect(foreignInvite.statusCode).toBe(200);
    const foreignList = await get('/api/webhooks', otherToken);
    expect(foreignList.json().endpoints).toHaveLength(1);
    // Keep the fixture clean: other account's endpoint is removed through its own API.
    await (
      await getApp()
    ).inject({
      method: 'DELETE',
      url: `/api/webhooks/${foreignList.json().endpoints[0].id}`,
      headers: auth(otherToken),
    });
  });

  it('delivers attendance.registered with an HMAC signature and a stable event id', async () => {
    const delivery = await waitFor(async () => {
      const [row] = await sql<{ id: string; event_id: string; status: string; payload: string }[]>`
        select id, event_id, status, payload from webhook_deliveries
        where endpoint_id = ${endpointId} and event_type = 'attendance.registered'`;
      return row ?? null;
    });
    resetCapture();
    const result = await dispatchWebhookPending(new Date());
    expect(result.sent).toBe(1);
    expect(captured).toHaveLength(1);
    const request = captured[0];
    expect(request.headers['x-attndio-event-id']).toBe(delivery.event_id);
    expect(request.headers['x-attndio-event-type']).toBe('attendance.registered');
    const signature = String(request.headers['x-attndio-signature']);
    const [timestampPart, versionPart] = signature.split(',');
    const timestamp = timestampPart.replace('t=', '');
    const digest = versionPart.replace('v1=', '');
    expect(digest).toBe(
      createHmac('sha256', secret)
        .update(`${timestamp}.${request.body}`)
        .digest('hex'),
    );
    const body = JSON.parse(request.body) as {
      id: string;
      type: string;
      data: { registrationId: string; email: string };
    };
    expect(body.id).toBe(delivery.event_id);
    expect(body.type).toBe('attendance.registered');
    expect(body.data.registrationId).toBe(guest.registration.id);

    const [sent] = await sql<{ status: string; attempts: number; delivered_at: string | null }[]>`
      select status, attempts, delivered_at from webhook_deliveries where id = ${delivery.id}`;
    expect(sent.status).toBe('sent');
    expect(sent.attempts).toBe(1);
    expect(sent.delivered_at).not.toBeNull();
  });

  it('delivers attendance.checked_in once and ignores a duplicate check-in', async () => {
    const checkIn = await post(`/api/attendance/occurrences/${occurrenceId}/check-in`, ownerToken, {
      recoveryCode: guest.recoveryCode,
    });
    expect(checkIn.statusCode, checkIn.body).toBe(200);
    await waitFor(async () => {
      const [row] = await sql<{ id: string }[]>`
        select id from webhook_deliveries
        where endpoint_id = ${endpointId} and event_type = 'attendance.checked_in'`;
      return row ?? null;
    });
    resetCapture();
    expect((await dispatchWebhookPending(new Date())).sent).toBe(1);
    expect(JSON.parse(captured[0].body).type).toBe('attendance.checked_in');

    const duplicate = await post(`/api/attendance/occurrences/${occurrenceId}/check-in`, ownerToken, {
      recoveryCode: guest.recoveryCode,
    });
    expect(duplicate.statusCode).toBe(200);
    const [count] = await sql<{ count: number }[]>`
      select count(*)::int as count from webhook_deliveries
      where endpoint_id = ${endpointId} and event_type = 'attendance.checked_in'`;
    expect(count.count).toBe(1);
  });

  it('retries a failed delivery with the same event id and records the failure', async () => {
    responseStatus = 500;
    const manual = await post(`/api/attendance/occurrences/${occurrenceId}/manual-registration`, ownerToken, {
      firstName: 'Retry',
      email: `retry-${Date.now()}@attndio.test`,
    });
    expect(manual.statusCode, manual.body).toBe(200);
    const delivery = await waitFor(async () => {
      const [row] = await sql<{ id: string; event_id: string; attempts: number }[]>`
        select id, event_id, attempts from webhook_deliveries
        where endpoint_id = ${endpointId} and event_type = 'attendance.registered'
          and status = 'pending' order by created_at desc limit 1`;
      return row ?? null;
    });
    resetCapture();
    const failed = await dispatchWebhookPending(new Date());
    expect(failed.failed).toBe(1);
    const [afterFailure] = await sql<
      { status: string; attempts: number; next_attempt_at: string; last_error: string }[]
    >`select status, attempts, next_attempt_at, last_error from webhook_deliveries where id = ${delivery.id}`;
    expect(afterFailure.status).toBe('failed');
    expect(afterFailure.attempts).toBe(1);
    expect(afterFailure.last_error).toBe('http_500');
    expect(new Date(afterFailure.next_attempt_at).getTime()).toBeGreaterThan(Date.now());

    responseStatus = 200;
    await sql`update webhook_deliveries set next_attempt_at = now() where id = ${delivery.id}`;
    resetCapture();
    expect((await dispatchWebhookPending(new Date())).sent).toBe(1);
    expect(captured[0].headers['x-attndio-event-id']).toBe(delivery.event_id);
    const [recovered] = await sql<{ status: string; attempts: number }[]>`
      select status, attempts from webhook_deliveries where id = ${delivery.id}`;
    expect(recovered).toMatchObject({ status: 'sent', attempts: 2 });
  });

  it('queues a test delivery and exposes the delivery log', async () => {
    const test = await post(`/api/webhooks/${endpointId}/test`, ownerToken, {});
    expect(test.statusCode, test.body).toBe(200);
    resetCapture();
    expect((await dispatchWebhookPending(new Date())).sent).toBe(1);
    expect(JSON.parse(captured[0].body).type).toBe('webhook.test');
    const deliveries = await get(`/api/webhooks/${endpointId}/deliveries?limit=50`, ownerToken);
    expect(deliveries.statusCode, deliveries.body).toBe(200);
    const types = deliveries.json().deliveries.map((row: { eventType: string }) => row.eventType);
    expect(types).toContain('webhook.test');
    expect(deliveries.body).not.toContain(secret);
  });

  it('delivers booking.created and booking.cancelled', async () => {
    const customer = await createUser(`webhook-customer-${Date.now()}@attndio.test`);
    ids.userIds.push(customer.id);
    const booked = await post('/api/tickets/book', customer.token, { queueId: bookingQueueId });
    expect(booked.statusCode, booked.body).toBe(200);
    ticketId = booked.json().ticket.id;
    await waitFor(async () => {
      const [row] = await sql<{ id: string }[]>`
        select id from webhook_deliveries
        where endpoint_id = ${endpointId} and event_type = 'booking.created'`;
      return row ?? null;
    });
    resetCapture();
    expect((await dispatchWebhookPending(new Date())).sent).toBe(1);
    const created = JSON.parse(captured[0].body);
    expect(created.type).toBe('booking.created');
    expect(created.data.ticketId).toBe(ticketId);

    const cancelled = await post(`/api/tickets/${ticketId}/cancel`, customer.token, {});
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    await waitFor(async () => {
      const [row] = await sql<{ id: string }[]>`
        select id from webhook_deliveries
        where endpoint_id = ${endpointId} and event_type = 'booking.cancelled'`;
      return row ?? null;
    });
    resetCapture();
    expect((await dispatchWebhookPending(new Date())).sent).toBe(1);
    expect(JSON.parse(captured[0].body).data.ticketId).toBe(ticketId);
  });

  it('emits waitlist.slot_filled when a cancellation promotes a waiter', async () => {
    const [occurrence] = await sql<{ id: string }[]>`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, status, capacity)
      values ((select queue_id from attendance_occurrences where id = ${occurrenceId}),
        ${new Date(Date.now() + 172_800_000).toISOString()},
        ${new Date(Date.now() + 180_000_000).toISOString()}, 'active', 1)
      returning id`;
    const first = await post(`/api/attendance/occurrences/${occurrence.id}/rsvp`, null, {
      firstName: 'First',
      email: `first-${Date.now()}@attndio.test`,
      rsvpStatus: 'going',
    });
    expect(first.statusCode, first.body).toBe(200);
    const second = await post(`/api/attendance/occurrences/${occurrence.id}/rsvp`, null, {
      firstName: 'Second',
      email: `second-${Date.now()}@attndio.test`,
      rsvpStatus: 'going',
    });
    expect(second.statusCode, second.body).toBe(200);
    const secondBody = second.json();
    expect(secondBody.registration.rsvpStatus).toBe('waitlisted');

    // Drain the two registration deliveries so the next dispatch is the promoted one.
    await sql`
      update webhook_deliveries set next_attempt_at = now() - interval '1 second'
      where endpoint_id = ${endpointId} and status in ('pending', 'failed')`;
    await dispatchWebhookPending(new Date(), 20);
    const [pending] = await sql<{ count: number }[]>`
      select count(*)::int as count from webhook_deliveries
      where endpoint_id = ${endpointId} and status in ('pending', 'failed')`;
    expect(pending.count).toBe(0);
    const cancelled = await post(
      `/api/attendance/registrations/${first.json().registration.id}/cancel`,
      null,
      { manageToken: first.json().manageToken },
    );
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    await waitFor(async () => {
      const [row] = await sql<{ id: string }[]>`
        select id from webhook_deliveries
        where endpoint_id = ${endpointId} and event_type = 'waitlist.slot_filled'`;
      return row ?? null;
    });
    await sql`
      update webhook_deliveries set next_attempt_at = now() - interval '1 second'
      where endpoint_id = ${endpointId} and status in ('pending', 'failed')`;
    resetCapture();
    expect((await dispatchWebhookPending(new Date())).sent).toBe(1);
    const body = JSON.parse(captured[0].body);
    expect(body.type).toBe('waitlist.slot_filled');
    expect(body.data.registrationId).toBe(secondBody.registration.id);
    expect(body.data.rsvpStatus).toBe('going');
  });
});
