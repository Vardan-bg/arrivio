import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { sql } from '../src/db';
import { getEntitlements } from '../src/lib/entitlements';
import { getPaymentDetails, initPayment } from '../src/lib/ameria';
import {
  quoteSubscriptionPrice,
  type SubscriptionPriceQuote,
} from '../src/shared/subscription-pricing';
import { auth, cleanupFixture, closeApp, createUser, getApp } from './helpers';

vi.mock('../src/lib/ameria', () => ({
  initPayment: vi.fn(),
  getPaymentDetails: vi.fn(),
  refundPayment: vi.fn(),
}));

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
const planIds: string[] = [];
type QuotedPlan = {
  id: string;
  price_monthly: number;
  base_price_monthly: number;
  pricing: SubscriptionPriceQuote;
};
let user: { id: string; token: string };

async function setCountry(countryCode: unknown, city: string | null = null, source = 'manual') {
  return (await getApp()).inject({
    method: 'PUT',
    url: '/api/account/region',
    payload: { countryCode, city, source, confirmed: true },
    headers: auth(user.token),
  });
}

async function plans(kind = 'owner'): Promise<QuotedPlan[]> {
  const response = await (
    await getApp()
  ).inject({
    method: 'GET',
    url: '/api/account/plans?kind=' + kind,
    headers: auth(user.token),
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json().plans;
}

async function region() {
  return (
    await (
      await getApp()
    ).inject({
      method: 'GET',
      url: '/api/account/region',
      headers: auth(user.token),
    })
  ).json().region;
}

async function purchase(path: 'initiate' | 'mock-pay', planId: string, quote?: unknown) {
  return (await getApp()).inject({
    method: 'POST',
    url: '/api/account/subscription/' + path,
    payload: { planId, ...(quote === undefined ? {} : { quote }) },
    headers: auth(user.token),
  });
}

describe('regional subscription checkout and region changes', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.mocked(initPayment).mockResolvedValue({
      ok: true,
      paymentId: 'regional-bank-payment',
      redirectUrl: 'https://pay.test/checkout',
    });
    user = await createUser('regional-' + randomUUID() + '@attndio.test');
    ids.userIds.push(user.id);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    if (planIds.length) await sql`delete from subscription_plans where id in ${sql(planIds)}`;
    await closeApp();
  });

  it('requires authentication for reading or changing the region', async () => {
    for (const method of ['GET', 'PUT'] as const) {
      const response = await (
        await getApp()
      ).inject({
        method,
        url: '/api/account/region',
        ...(method === 'PUT' ? { payload: { countryCode: 'AM', source: 'manual' } } : {}),
      });
      expect(response.statusCode).toBe(401);
    }
  });

  it('does not infer a pricing region from language, request headers or URL parameters', async () => {
    expect(await region()).toEqual({ countryCode: null, city: null, source: null });
    const response = await (
      await getApp()
    ).inject({
      method: 'GET',
      url: '/api/account/plans?countryCode=AM&coefficient=0.01&locale=hy',
      headers: { ...auth(user.token), 'cf-ipcountry': 'AM', 'accept-language': 'hy' },
    });
    const premium = response.json().plans.find((plan: QuotedPlan) => plan.id === 'premium');
    expect(premium.price_monthly).toBe(premium.base_price_monthly);
    expect(premium.pricing).toMatchObject({ countryCode: null, coefficient: 1 });
    for (const path of ['initiate', 'mock-pay'] as const) {
      const started = await purchase(path, 'premium');
      expect(started.statusCode).toBe(409);
      expect(started.json().error).toBe('region_required');
    }
    expect(initPayment).not.toHaveBeenCalled();
  });

  it('uses the selected country for both product kinds without duplicating plans or requiring a street address', async () => {
    const before = await sql`select id, price_monthly from subscription_plans order by id`;
    expect((await setCountry(' am ', 'Yerevan', 'gps')).statusCode).toBe(200);
    expect(await region()).toEqual({ countryCode: 'AM', city: 'Yerevan', source: 'gps' });
    for (const kind of ['owner', 'consumer']) {
      for (const plan of await plans(kind)) {
        expect(plan.pricing).toEqual(quoteSubscriptionPrice(plan.base_price_monthly, 'AM'));
        expect(plan.price_monthly).toBe(plan.pricing.amount);
      }
    }
    expect(await sql`select id, price_monthly from subscription_plans order by id`).toEqual(before);
  });

  it.each([
    ['US', 3, 7, 20],
    ['AM', 2, 5, 14],
    ['IN', 1.5, 3.5, 10],
    ['ET', 1, 2.5, 7],
  ])(
    'lists the complete user and owner launch catalogs in %s',
    async (country, personal, pro, business) => {
      await setCountry(country);
      const consumer = await plans('consumer');
      const owner = await plans('owner');
      for (const [catalog, expected] of [
        [consumer, { consumer_free: 0, consumer_premium: personal, consumer_pro: pro }],
        [owner, { free: 0, premium: business }],
      ] as const) {
        for (const [id, amount] of Object.entries(expected)) {
          expect(catalog.find((plan) => plan.id === id)?.price_monthly).toBe(amount);
        }
      }
      expect(consumer.some((plan) => plan.id === 'premium')).toBe(false);
      expect(owner.some((plan) => plan.id.startsWith('consumer_'))).toBe(false);
    },
  );

  it('validates country and selection source, and isolates accounts', async () => {
    const unconfirmed = await (
      await getApp()
    ).inject({
      method: 'PUT',
      url: '/api/account/region',
      headers: auth(user.token),
      payload: { countryCode: 'US', city: 'Boston', source: 'ip', confirmed: false },
    });
    expect(unconfirmed.statusCode).toBe(400);
    expect(unconfirmed.json().error).toBe('region_confirmation_required');
    expect((await region()).countryCode).toBeNull();
    for (const country of ['XX', 'USA', '', null, {}, 7]) {
      expect((await setCountry(country)).statusCode).toBe(400);
    }
    expect((await setCountry('AM', null, 'default')).statusCode).toBe(400);
    expect((await setCountry('AM', 'x'.repeat(121))).statusCode).toBe(400);
    await setCountry('AM');
    const other = await createUser('regional-other-' + randomUUID() + '@attndio.test');
    ids.userIds.push(other.id);
    const response = await (
      await getApp()
    ).inject({
      method: 'GET',
      url: '/api/account/region',
      headers: auth(other.token),
    });
    expect(response.json().region.countryCode).toBeNull();
  });

  it('rejects direct authenticated writes to the region table', async () => {
    await expect(
      sql.begin(async (tx) => {
        await tx`select set_config('request.jwt.claim.sub', ${user.id}, true)`;
        await tx`set local role authenticated`;
        await tx`insert into account_regions (owner_id, country_code, source) values (${user.id}, 'AM', 'manual')`;
      }),
    ).rejects.toThrow(/row-level security|permission denied/);
  });

  it.each(['initiate', 'mock-pay'] as const)(
    'rejects stale and forged quotes in %s before writing or charging',
    async (path) => {
      await setCountry('US');
      const standard = (await plans()).find((p) => p.id === 'premium')!;
      await setCountry('AM');
      expect((await purchase(path, standard.id, standard.pricing)).statusCode).toBe(409);
      const actual = (await plans()).find((p) => p.id === 'premium')!;
      const forged = await purchase(path, actual.id, {
        ...actual.pricing,
        amount: 0.01,
        coefficient: 0.001,
      });
      expect(forged.json().error).toBe('subscription_price_changed');
      expect(initPayment).not.toHaveBeenCalled();
      expect(await sql`select id from payment_intents where user_id = ${user.id}`).toHaveLength(0);
    },
  );

  it('passes the server amount to the bank and freezes the full price snapshot', async () => {
    await setCountry('AM');
    const premium = (await plans()).find((p) => p.id === 'premium')!;
    const response = await purchase('initiate', premium.id, premium.pricing);
    expect(response.statusCode, response.body).toBe(200);
    expect(initPayment).toHaveBeenCalledWith(
      expect.objectContaining({ amount: premium.price_monthly, currency: 'USD' }),
    );
    const [intent] = await sql`select * from payment_intents where user_id = ${user.id}`;
    expect(Number(intent.amount)).toBe(premium.price_monthly);
    expect(Number(intent.pricing_base_amount)).toBe(premium.base_price_monthly);
    expect(Number(intent.pricing_coefficient)).toBe(0.7);
    expect(intent.billing_country_code).toBe('AM');
    expect(intent.pricing_version).toBe(premium.pricing.version);
    // A new selected region must not rewrite an already started payment.
    expect((await setCountry('US')).statusCode).toBe(200);
    const [frozen] =
      await sql`select amount, billing_country_code from payment_intents where id = ${intent.id}`;
    expect(Number(frozen.amount)).toBe(premium.price_monthly);
    expect(frozen.billing_country_code).toBe('AM');
  });

  it('serializes duplicate checkout starts', async () => {
    await setCountry('AM');
    const responses = await Promise.all([
      purchase('initiate', 'premium'),
      purchase('initiate', 'premium'),
    ]);
    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(initPayment).toHaveBeenCalledTimes(1);
  });

  it('preserves both paid periods and access, and notifies with each new regional price', async () => {
    await setCountry('AM');
    for (const plan of ['premium', 'consumer_premium']) {
      expect((await purchase('mock-pay', plan)).statusCode).toBe(200);
    }
    const before =
      await sql`select * from account_subscriptions where owner_id = ${user.id} order by kind`;
    const count = await sql`select id from payment_intents where user_id = ${user.id}`;
    const changed = await setCountry('IN', 'Delhi');
    expect(changed.statusCode).toBe(200);
    const notices = changed.json().notices;
    expect(notices).toHaveLength(2);
    for (const notice of notices) {
      const subscription = before.find((row) => row.kind === notice.kind)!;
      const plan = (await plans(notice.kind)).find((row) => row.id === subscription.plan_id)!;
      expect(new Date(notice.accessUntil).toISOString()).toBe(
        new Date(subscription.expires_at).toISOString(),
      );
      expect(notice.nextPrice).toBe(plan.price_monthly);
      expect(notice.currency).toBe('USD');
      expect((await getEntitlements(user.id, notice.kind)).planId).toBe(subscription.plan_id);
    }
    expect(
      await sql`select * from account_subscriptions where owner_id = ${user.id} order by kind`,
    ).toEqual(before);
    expect(await sql`select id from payment_intents where user_id = ${user.id}`).toEqual(count);
    expect(initPayment).not.toHaveBeenCalled();
    // A same-country city correction or repeat sync must not repeat the alert.
    expect((await setCountry('IN', 'Mumbai', 'gps')).json().notices).toEqual([]);
    expect((await setCountry('IN', 'Mumbai', 'gps')).json().notices).toEqual([]);
  });

  it('does not notify free or expired accounts, and permits correction of the selected region', async () => {
    expect((await setCountry('AM')).json().notices).toEqual([]);
    await purchase('mock-pay', 'premium');
    await sql`update account_subscriptions set expires_at = now() - interval '1 second' where owner_id = ${user.id}`;
    expect((await setCountry('US')).json().notices).toEqual([]);
    expect(await region()).toEqual({ countryCode: 'US', city: null, source: 'manual' });
  });

  it('blocks early repurchase without shortening access, then allows resubscription at the new price after expiry', async () => {
    await setCountry('AM');
    await purchase('mock-pay', 'premium');
    await setCountry('US');
    for (const path of ['initiate', 'mock-pay'] as const) {
      const response = await purchase(path, 'premium');
      expect(response.statusCode).toBe(409);
      expect(response.json().error).toBe('subscription_still_active');
    }
    await sql`update account_subscriptions set expires_at = now() - interval '1 second' where owner_id = ${user.id} and kind = 'owner'`;
    const plan = (await plans()).find((p) => p.id === 'premium')!;
    const response = await purchase('mock-pay', plan.id, plan.pricing);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().subscription.paid_pricing).toEqual(plan.pricing);
    expect(response.json().subscription.paid_pricing.countryCode).toBe('US');
    expect(response.json().pricing.amount).toBe(plan.base_price_monthly);
  });

  it('keeps the saved amount after a catalog and selected-region change, including repeated callbacks', async () => {
    const planId = 'regional-' + randomUUID();
    planIds.push(planId);
    await sql`insert into subscription_plans (id, name, kind, price_monthly) values (${planId}, 'Regional test', 'owner', 9.99)`;
    await setCountry('AM');
    const started = await purchase('initiate', planId);
    const { orderId, pricing } = started.json();
    await sql`update subscription_plans set price_monthly = 200 where id = ${planId}`;
    await setCountry('US');
    vi.mocked(getPaymentDetails).mockResolvedValue({
      paid: true,
      amount: pricing.amount,
      currency: 'USD',
      orderId,
      state: 'Deposited',
    });
    for (let i = 0; i < 2; i++) {
      const callback = await (
        await getApp()
      ).inject({
        method: 'GET',
        url:
          '/api/payments/ameria/callback?orderID=' +
          orderId +
          '&paymentID=regional-bank-payment&resposneCode=00',
      });
      expect(new URL(callback.headers.location!).searchParams.get('status')).toBe('success');
    }
    const [subscription] =
      await sql`select paid_pricing from account_subscriptions where owner_id = ${user.id} and kind = 'owner'`;
    expect(subscription.paid_pricing).toEqual(pricing);
    expect(subscription.paid_pricing.amount).toBe(7);
    expect(subscription.paid_pricing.countryCode).toBe('AM');
    expect((await region()).countryCode).toBe('US');
    expect(getPaymentDetails).toHaveBeenCalledTimes(1);
  });

  it('finalizes a saved v1 cent-price checkout after the rounding policy changes', async () => {
    const planId = 'regional-legacy-' + randomUUID();
    planIds.push(planId);
    await sql`insert into subscription_plans (id, name, kind, price_monthly) values (${planId}, 'Legacy quote', 'owner', 9.99)`;
    await setCountry('AM');
    const { orderId } = (await purchase('initiate', planId)).json();
    // Reproduce an intent saved by the previous backend before this rollout.
    await sql`update payment_intents set amount = 6.99, pricing_version = 'regional-2026-10-v1' where user_id = ${user.id}`;
    await sql`update subscription_plans set price_monthly = 20 where id = ${planId}`;
    await setCountry('US');
    vi.mocked(initPayment).mockClear();
    vi.mocked(getPaymentDetails).mockResolvedValue({
      paid: true,
      amount: 6.99,
      currency: 'USD',
      orderId,
      state: 'Deposited',
    });
    const callback = await (
      await getApp()
    ).inject({
      method: 'GET',
      url:
        '/api/payments/ameria/callback?orderID=' +
        orderId +
        '&paymentID=regional-bank-payment&resposneCode=00',
    });
    expect(new URL(callback.headers.location!).searchParams.get('status')).toBe('success');
    const [subscription] =
      await sql`select paid_pricing from account_subscriptions where owner_id = ${user.id} and kind = 'owner'`;
    expect(subscription.paid_pricing).toEqual({
      countryCode: 'AM',
      coefficient: 0.7,
      version: 'regional-2026-10-v1',
      baseAmount: 9.99,
      amount: 6.99,
      currency: 'USD',
    });
    expect(initPayment).not.toHaveBeenCalled();
  });

  it('rejects a bank amount differing from the regional intent', async () => {
    await setCountry('AM');
    const { orderId, pricing } = (await purchase('initiate', 'premium')).json();
    vi.mocked(getPaymentDetails).mockResolvedValue({
      paid: true,
      amount: pricing.baseAmount,
      currency: 'USD',
      orderId,
      state: 'Deposited',
    });
    const callback = await (
      await getApp()
    ).inject({
      method: 'GET',
      url:
        '/api/payments/ameria/callback?orderID=' +
        orderId +
        '&paymentID=regional-bank-payment&resposneCode=00',
    });
    expect(new URL(callback.headers.location!).searchParams.get('status')).toBe('failed');
    expect((await getEntitlements(user.id, 'owner')).planId).toBe('free');
  });
});
