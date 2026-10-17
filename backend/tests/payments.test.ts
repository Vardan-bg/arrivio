import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanupFixture, closeApp, createOrg, createQueue, createUser, getApp, fixtureToken, auth } from './helpers';
import { sql } from '../src/db';

vi.mock('../src/lib/ameria', () => ({
  initPayment: vi.fn(),
  getPaymentDetails: vi.fn(),
  refundPayment: vi.fn(),
}));

import { initPayment, getPaymentDetails, refundPayment } from '../src/lib/ameria';

const mockedInit = vi.mocked(initPayment);
const mockedDetails = vi.mocked(getPaymentDetails);
const mockedRefund = vi.mocked(refundPayment);

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

// Payment intents created by a test must not survive it: `initiate` resolves
// the queue by price only, so a leaked pending intent for the same amount
// makes a later callback test finalize against the wrong queue.
const createdIntentIds: string[] = [];

async function freshUser(prefix: string): Promise<{ id: string; token: string }> {
  const u = await createUser(`${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@arrivio.test`);
  ids.userIds.push(u.id);
  return { id: u.id, token: fixtureToken(u.email) };
}

async function freshIntentId(orderId: number): Promise<string> {
  const intent = (await sql<{ id: string }[]>`select id from payment_intents where order_id = ${orderId}`)[0];
  createdIntentIds.push(intent.id);
  return intent.id;
}

describe('payments', () => {
  let ownerToken = '';
  let freeQueueId = '';
  let paidQueueId = '';

  beforeAll(async () => {
    await getApp();
    const owner = await createUser(`owner-p-${Date.now()}@arrivio.test`, { isOwner: true });
    ids.userIds.push(owner.id);
    ownerToken = fixtureToken(owner.email);
    const orgId = await createOrg(ownerToken, `org-p-${Date.now()}`);
    ids.orgIds.push(orgId);
    const free = await createQueue(orgId, owner.id, { mode: 'queue', name: 'p-free' });
    const paid = await createQueue(orgId, owner.id, { mode: 'booking', name: 'p-paid', isPaid: true, price: 25, currency: 'USD' });
    freeQueueId = free.id;
    paidQueueId = paid.id;
    ids.queueIds.push(freeQueueId, paidQueueId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  afterEach(async () => {
    if (createdIntentIds.length) {
      await sql`delete from payment_intents where id in ${sql(createdIntentIds)}`;
      createdIntentIds.length = 0;
    }
  });

  beforeEach(() => {
    mockedInit.mockReset();
    mockedDetails.mockReset();
    mockedRefund.mockReset();
    mockedInit.mockResolvedValue({ ok: true, paymentId: 'MOCK-PAY-1', redirectUrl: 'https://mock-pay.example/1' });
    mockedDetails.mockResolvedValue({ paid: true, amount: 25, state: 'paid' });
  });

  it('initiate requires auth', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/payments/initiate',
      payload: { queueId: paidQueueId, platform: 'web' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('initiate rejects missing queueId and free queues', async () => {
    const app = await getApp();
    const user = await freshUser('payer');

    const missing = await app.inject({ method: 'POST', url: '/api/payments/initiate', payload: {}, headers: auth(user.token) });
    expect(missing.statusCode).toBe(400);

    const free = await app.inject({
      method: 'POST',
      url: '/api/payments/initiate',
      payload: { queueId: freeQueueId, platform: 'web' },
      headers: auth(user.token),
    });
    expect(free.statusCode).toBe(400);
    expect((free.json() as { error: string }).error).toBe('Queue is not a paid queue');
  });

  it('initiate creates a pending intent with order id from the sequence', async () => {
    const app = await getApp();
    const user = await freshUser('payer');

    const res = await app.inject({
      method: 'POST',
      url: '/api/payments/initiate',
      payload: { queueId: paidQueueId, platform: 'web' },
      headers: auth(user.token),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { orderId: number; redirectUrl: string };
    expect(body.redirectUrl).toBe('https://mock-pay.example/1');
    expect(mockedInit).toHaveBeenCalledTimes(1);
    expect(Number(mockedInit.mock.calls[0][0].amount)).toBe(25);

    const rows = await sql`select status, amount, currency from payment_intents where order_id = ${body.orderId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('pending');
    expect(Number(rows[0].amount)).toBe(25);
    expect(rows[0].currency).toBe('USD');
  });

  it('initiate surfaces provider failure as 502', async () => {
    const app = await getApp();
    const user = await freshUser('payer');
    mockedInit.mockResolvedValueOnce({ ok: false, error: 'bank down' });
    const res = await app.inject({
      method: 'POST',
      url: '/api/payments/initiate',
      payload: { queueId: paidQueueId, platform: 'web' },
      headers: auth(user.token),
    });
    expect(res.statusCode).toBe(502);
  });

  it('mock-pay books atomically with fees and payment columns', async () => {
    const app = await getApp();
    const user = await freshUser('buyer');

    const res = await app.inject({
      method: 'POST',
      url: '/api/payments/mock-pay',
      payload: { queueId: paidQueueId },
      headers: auth(user.token),
    });
    expect(res.statusCode).toBe(200);
    const ticketId = (res.json() as { ticket: { id: string } }).ticket.id;

    const rows = await sql`select payment_status, amount_paid, platform_fee, org_payout, status from tickets where id = ${ticketId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('waiting');
    expect(rows[0].payment_status).toBe('paid');
    expect(Number(rows[0].amount_paid)).toBe(25);
    // 25 * 3% + $0.50 = 1.25 fee, payout 23.75
    expect(Number(rows[0].platform_fee)).toBeCloseTo(1.25, 2);
    expect(Number(rows[0].org_payout)).toBeCloseTo(23.75, 2);
  });

  it('mock-pay refuses free queues', async () => {
    const app = await getApp();
    const user = await freshUser('buyer');
    const res = await app.inject({
      method: 'POST',
      url: '/api/payments/mock-pay',
      payload: { queueId: freeQueueId },
      headers: auth(user.token),
    });
    expect(res.statusCode).toBe(400);
  });

  it('mock-pay cannot double-book an active user', async () => {
    const app = await getApp();
    const user = await freshUser('buyer');
    const first = await app.inject({
      method: 'POST',
      url: '/api/payments/mock-pay',
      payload: { queueId: paidQueueId },
      headers: auth(user.token),
    });
    expect(first.statusCode).toBe(200);
    const second = await app.inject({
      method: 'POST',
      url: '/api/payments/mock-pay',
      payload: { queueId: paidQueueId },
      headers: auth(user.token),
    });
    expect(second.statusCode).toBe(409);
  });

  it('callback completes the intent, books the ticket, and redirects', async () => {
    const app = await getApp();
    const user = await freshUser('payer');

    const started = await app.inject({
      method: 'POST',
      url: '/api/payments/initiate',
      payload: { queueId: paidQueueId, platform: 'web' },
      headers: auth(user.token),
    });
    const { orderId } = started.json() as { orderId: number };
    const intentId = await freshIntentId(orderId);

    const res = await app.inject({
      method: 'GET',
      url: `/api/payments/ameria/callback?paymentID=MOCK-PAY-1&orderID=${orderId}&resposneCode=00&opaque=${intentId}`,
    });
    expect(res.statusCode).toBe(302);
    const location = res.headers.location ?? '';
    expect(location).toContain('status=success');
    expect(location).toContain(`orderId=${orderId}`);

    const intent2 = (await sql`select status from payment_intents where order_id = ${orderId}`)[0];
    expect(intent2.status).toBe('completed');
    const tickets = await sql`select payment_status, status from tickets where queue_id = ${paidQueueId} and user_id = ${user.id}`;
    expect(tickets).toHaveLength(1);
    expect(tickets[0].payment_status).toBe('paid');
  });

  it('callback is idempotent: second hit does not double-book', async () => {
    const app = await getApp();
    const user = await freshUser('payer');

    const started = await app.inject({
      method: 'POST',
      url: '/api/payments/initiate',
      payload: { queueId: paidQueueId, platform: 'web' },
      headers: auth(user.token),
    });
    const { orderId } = started.json() as { orderId: number };
    const intentId = await freshIntentId(orderId);
    const url = `/api/payments/ameria/callback?paymentID=MOCK-PAY-1&orderID=${orderId}&resposneCode=00&opaque=${intentId}`;
    const first = await app.inject({ method: 'GET', url });
    expect(first.statusCode).toBe(302);
    const second = await app.inject({ method: 'GET', url });
    expect(second.statusCode).toBe(302);

    const tickets = await sql`select id from tickets where queue_id = ${paidQueueId} and user_id = ${user.id}`;
    expect(tickets).toHaveLength(1);
  });

  it('callback rejects an amount mismatch', async () => {
    const app = await getApp();
    const user = await freshUser('payer');
    mockedDetails.mockResolvedValueOnce({ paid: true, amount: 99, state: 'paid' });

    const started = await app.inject({
      method: 'POST',
      url: '/api/payments/initiate',
      payload: { queueId: paidQueueId, platform: 'web' },
      headers: auth(user.token),
    });
    const { orderId } = started.json() as { orderId: number };
    const intentId = await freshIntentId(orderId);

    const res = await app.inject({
      method: 'GET',
      url: `/api/payments/ameria/callback?paymentID=MOCK-PAY-1&orderID=${orderId}&resposneCode=00&opaque=${intentId}`,
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location ?? '').toContain('status=failed');

    const intent2 = (await sql`select status, error from payment_intents where order_id = ${orderId}`)[0];
    expect(intent2.status).toBe('failed');
    expect(intent2.error).toContain('Amount mismatch');

    const tickets = await sql`select id from tickets where queue_id = ${paidQueueId} and user_id = ${user.id}`;
    expect(tickets).toHaveLength(0);
  });

  it('callback refunds instead of finalizing when the account was deleted mid-checkout', async () => {
    const app = await getApp();
    const user = await freshUser('payer');
    mockedRefund.mockResolvedValue({ ok: true });

    const started = await app.inject({
      method: 'POST',
      url: '/api/payments/initiate',
      payload: { queueId: paidQueueId, platform: 'web' },
      headers: auth(user.token),
    });
    const { orderId } = started.json() as { orderId: number };
    const intentId = await freshIntentId(orderId);

    // I11: account deletion keeps the intent, blanking its user.
    await sql`delete from auth.users where id = ${user.id}`;
    const afterDelete = (await sql<{ user_id: string | null }[]>`
      select user_id from payment_intents where id = ${intentId}`)[0];
    expect(afterDelete.user_id).toBeNull();

    const before = await sql<{ c: number }[]>`
      select count(*)::int as c from tickets where queue_id = ${paidQueueId}`;
    const res = await app.inject({
      method: 'GET',
      url: `/api/payments/ameria/callback?paymentID=MOCK-PAY-1&orderID=${orderId}&resposneCode=00&opaque=${intentId}`,
    });
    expect(res.statusCode).toBe(302);
    const location = new URL(res.headers.location ?? 'http://localhost/');
    expect(location.searchParams.get('status')).toBe('failed');
    expect(location.searchParams.get('error')).toContain('Account deleted');

    const intent2 = (await sql<{ status: string; error: string }[]>`
      select status, error from payment_intents where order_id = ${orderId}`)[0];
    expect(intent2.status).toBe('failed');
    expect(intent2.error).toBe('Account deleted');
    expect(mockedRefund).toHaveBeenCalledWith('MOCK-PAY-1', 25);

    // Nothing was delivered, so no ticket may have been created.
    const after = await sql<{ c: number }[]>`
      select count(*)::int as c from tickets where queue_id = ${paidQueueId}`;
    expect(after[0].c).toBe(before[0].c);
  });

  it('callback 404s on unknown order', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: '/api/payments/ameria/callback?paymentID=X&orderID=999999999&resposneCode=00&opaque=00000000-0000-0000-0000-000000000000',
    });
    expect(res.statusCode).toBe(404);
  });

  it('status endpoint: 401 unauth, 404 for others, 200 for the payer', async () => {
    const app = await getApp();
    const user = await freshUser('payer');

    const started = await app.inject({
      method: 'POST',
      url: '/api/payments/initiate',
      payload: { queueId: paidQueueId, platform: 'web' },
      headers: auth(user.token),
    });
    const { orderId } = started.json() as { orderId: number };

    const unauth = await app.inject({ method: 'GET', url: `/api/payments/status/${orderId}` });
    expect(unauth.statusCode).toBe(401);

    const stranger = await freshUser('stranger');
    const notOwner = await app.inject({
      method: 'GET',
      url: `/api/payments/status/${orderId}`,
      headers: auth(stranger.token),
    });
    expect(notOwner.statusCode).toBe(404);

    const queueOwner = await app.inject({
      method: 'GET',
      url: `/api/payments/status/${orderId}`,
      headers: auth(ownerToken),
    });
    expect(queueOwner.statusCode).toBe(404);

    const payer = await app.inject({
      method: 'GET',
      url: `/api/payments/status/${orderId}`,
      headers: auth(user.token),
    });
    expect(payer.statusCode).toBe(200);
    expect((payer.json() as { status: string }).status).toBe('pending');
  });

  it('refund: 400 missing id, 404 unknown, 403 non-owner, 400 not refundable, 200 owner', async () => {
    const app = await getApp();
    const missing = await app.inject({ method: 'POST', url: '/api/payments/refund', payload: {}, headers: auth(ownerToken) });
    expect(missing.statusCode).toBe(400);

    const unknown = await app.inject({
      method: 'POST',
      url: '/api/payments/refund',
      payload: { ticketId: '00000000-0000-0000-0000-000000000000' },
      headers: auth(ownerToken),
    });
    expect(unknown.statusCode).toBe(404);

    const buyer = await freshUser('buyer');
    const paid = await app.inject({
      method: 'POST',
      url: '/api/payments/mock-pay',
      payload: { queueId: paidQueueId },
      headers: auth(buyer.token),
    });
    const ticketId = (paid.json() as { ticket: { id: string } }).ticket.id;

    const nonOwner = await app.inject({
      method: 'POST',
      url: '/api/payments/refund',
      payload: { ticketId },
      headers: auth(buyer.token),
    });
    expect(nonOwner.statusCode).toBe(403);

    const freer = await freshUser('freer');
    const freeTicket = await app.inject({
      method: 'POST',
      url: '/api/tickets/book',
      payload: { queueId: freeQueueId },
      headers: auth(freer.token),
    });
    const freeTicketId = (freeTicket.json() as { ticket: { id: string } }).ticket.id;
    const notRefundable = await app.inject({
      method: 'POST',
      url: '/api/payments/refund',
      payload: { ticketId: freeTicketId },
      headers: auth(ownerToken),
    });
    expect(notRefundable.statusCode).toBe(400);
    expect((notRefundable.json() as { error: string }).error).toBe('Ticket is not in a refundable state');

    const ok = await app.inject({
      method: 'POST',
      url: '/api/payments/refund',
      payload: { ticketId },
      headers: auth(ownerToken),
    });
    expect(ok.statusCode).toBe(200);
    const refunded = (await sql`select payment_status from tickets where id = ${ticketId}`)[0];
    expect(refunded.payment_status).toBe('refunded');
  });
});