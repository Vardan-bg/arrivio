import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { cleanupFixture, closeApp, createOrg, createQueue, createUser, getApp, fixtureToken, auth, selectRegion } from './helpers';
import { sql } from '../src/db';
import { config } from '../src/config';

// The initiate route talks to the bank; stub it so the guard logic is tested
// without a network call.
vi.mock('../src/lib/ameria', () => ({
  initPayment: vi.fn(async () => ({
    ok: true,
    paymentId: 'test_payment',
    redirectUrl: 'https://pay.test/checkout',
  })),
  getPaymentDetails: vi.fn(),
  refundPayment: vi.fn(),
}));

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('account subscription (H1-H3)', () => {
  let ownerToken = '';
  let ownerId = '';
  let paidQueueId = '';

  beforeAll(async () => {
    await getApp();
    const owner = await createUser(`owner-sub-${Date.now()}@attndio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = fixtureToken(owner.email);
    await selectRegion(ownerToken);
    const orgId = await createOrg(ownerToken, `org-sub-${Date.now()}`);
    ids.orgIds.push(orgId);
    const paid = await createQueue(orgId, owner.id, {
      mode: 'booking',
      name: 'sub-paid',
      isPaid: true,
      price: 25,
      currency: 'USD',
    });
    paidQueueId = paid.id;
    ids.queueIds.push(paidQueueId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('returns a free subscription for a fresh account', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: '/api/account/subscription',
      headers: auth(ownerToken),
    });
    expect(res.statusCode).toBe(200);
    const { subscription } = res.json() as { subscription: { plan_id: string } };
    expect(subscription.plan_id).toBe('free');
  });

  it('rejects a paid plan without payment', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/account/subscription',
      payload: { planId: 'premium' },
      headers: auth(ownerToken),
    });
    expect(res.statusCode).toBe(400);
    expect((res.json() as { error: string }).error).toBe('payment_required');
  });

  it('free-only launch advertises unavailability and refuses every paid checkout', async () => {
    const app = await getApp();
    const original = config.paymentProvider;
    try {
      (config as { paymentProvider: string }).paymentProvider = 'disabled';

      const read = await app.inject({
        method: 'GET',
        url: '/api/account/subscription',
        headers: auth(ownerToken),
      });
      expect(read.statusCode).toBe(200);
      expect((read.json() as { payments: { available: boolean; provider: string } }).payments).toEqual(
        { available: false, provider: 'disabled' },
      );

      for (const [method, url] of [
        ['POST', '/api/account/subscription/mock-pay'],
        ['POST', '/api/account/subscription/initiate'],
        ['POST', '/api/payments/mock-pay'],
      ] as const) {
        const res = await app.inject({
          method,
          url,
          payload: { planId: 'premium', queueId: paidQueueId },
          headers: auth(ownerToken),
        });
        expect(res.statusCode, `${url}: ${res.body}`).toBe(403);
        expect((res.json() as { error: string }).error).toBe('payments_unavailable');
      }

      // Downgrading to the free plan must keep working (nothing to pay).
      const free = await app.inject({
        method: 'POST',
        url: '/api/account/subscription',
        payload: { planId: 'free' },
        headers: auth(ownerToken),
      });
      expect(free.statusCode).toBe(200);
    } finally {
      (config as { paymentProvider: string }).paymentProvider = original;
    }
  });

  it('mock checkout upgrades the account and applies premium rates to its queues', async () => {
    const app = await getApp();
    const upgrade = await app.inject({
      method: 'POST',
      url: '/api/account/subscription/mock-pay',
      payload: { planId: 'premium' },
      headers: auth(ownerToken),
    });
    expect(upgrade.statusCode, upgrade.body).toBe(200);
    expect((upgrade.json() as { subscription: { plan_id: string } }).subscription.plan_id).toBe('premium');

    // Mock-pay a ticket: fees must come from the account (2% + 0.30),
    // not from the organization's platform default (3% + 0.50).
    const book = await app.inject({
      method: 'POST',
      url: '/api/payments/mock-pay',
      payload: { queueId: paidQueueId },
      headers: auth(ownerToken),
    });
    expect(book.statusCode).toBe(200);

    const rows = await sql<{ platform_fee: string; org_payout: string; amount_paid: string }[]>`
      select platform_fee, org_payout, amount_paid from tickets where queue_id = ${paidQueueId}`;
    expect(Number(rows[0].amount_paid)).toBe(25);
    // 25 * 0.02 + 0.30 = 0.80
    expect(Number(rows[0].platform_fee)).toBe(0.8);
    expect(Number(rows[0].org_payout)).toBe(24.2);
  });

  it('downgrade back to free is allowed without payment', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/account/subscription',
      payload: { planId: 'free' },
      headers: auth(ownerToken),
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { subscription: { plan_id: string } }).subscription.plan_id).toBe('free');

    const rows = await sql<{ plan_id: string }[]>`
      select plan_id from account_subscriptions where owner_id = ${ownerId} and kind = 'owner'`;
    expect(rows[0].plan_id).toBe('free');
  });

  it('consumer subscription is separate from the owner one', async () => {
    const app = await getApp();
    // Fresh account: both kinds start free.
    const free = await app.inject({
      method: 'GET',
      url: '/api/account/subscription?kind=consumer',
      headers: auth(ownerToken),
    });
    expect(free.statusCode).toBe(200);
    const freeBody = free.json() as { subscription: { plan_id: string; kind: string } };
    expect(freeBody.subscription.kind).toBe('consumer');
    expect(freeBody.subscription.plan_id).toBe('consumer_free');

    // Buying the consumer plan must not touch the owner subscription.
    const upgrade = await app.inject({
      method: 'POST',
      url: '/api/account/subscription/mock-pay',
      payload: { planId: 'consumer_premium' },
      headers: auth(ownerToken),
    });
    expect(upgrade.statusCode, upgrade.body).toBe(200);
    expect((upgrade.json() as { subscription: { kind: string; plan_id: string } }).subscription.plan_id)
      .toBe('consumer_premium');

    const kindRows = await sql<{ kind: string; plan_id: string }[]>`
      select kind, plan_id from account_subscriptions
      where owner_id = ${ownerId} order by kind`;
    expect(kindRows).toHaveLength(2);
    expect(kindRows.find((r) => r.kind === 'consumer')?.plan_id).toBe('consumer_premium');
    expect(kindRows.find((r) => r.kind === 'owner')?.plan_id).toBe('free');
  });

  it('expires an abandoned checkout so the plan can be retried', async () => {
    const app = await getApp();
    const [plan] = await sql`select price_monthly from subscription_plans where id='premium'`;
    const orderId = Number((await sql<{ v: string }[]>`select nextval('ameria_order_id_seq')::bigint as v`)[0].v);
    await sql`
      insert into payment_intents
        (user_id, plan_id, subscription_kind, platform, amount, currency, order_id, status, created_at)
      values
        (${ownerId}, 'premium', 'owner', 'web', 9, 'USD', ${orderId}, 'pending', now() - interval '2 hours')`;

    const res = await app.inject({
      method: 'POST',
      url: '/api/account/subscription/initiate',
      payload: {
        planId: 'premium',
        holdConsent: { amount: Number(plan.price_monthly), currency: 'USD' },
      },
      headers: auth(ownerToken),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as { redirectUrl: string }).redirectUrl).toBeTruthy();

    const stale = await sql<{ status: string }[]>`
      select status from payment_intents where order_id = ${orderId}`;
    expect(stale[0].status).toBe('failed');
  });

  it('still blocks a fresh checkout in progress', async () => {
    const app = await getApp();
    const [plan] = await sql`select price_monthly from subscription_plans where id='premium'`;
    const orderId = Number((await sql<{ v: string }[]>`select nextval('ameria_order_id_seq')::bigint as v`)[0].v);
    await sql`
      insert into payment_intents
        (user_id, plan_id, subscription_kind, platform, amount, currency, order_id, status)
      values
        (${ownerId}, 'premium', 'owner', 'web', 9, 'USD', ${orderId}, 'pending')`;

    const res = await app.inject({
      method: 'POST',
      url: '/api/account/subscription/initiate',
      payload: {
        planId: 'premium',
        holdConsent: { amount: Number(plan.price_monthly), currency: 'USD' },
      },
      headers: auth(ownerToken),
    });
    expect(res.statusCode).toBe(409);
    expect((res.json() as { error: string }).error).toBe('checkout_in_progress');
  });
});
