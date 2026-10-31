import { randomUUID } from 'node:crypto';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { auth, cleanupFixture, closeApp, createUser, getApp, selectRegion } from './helpers';
import { sql } from '../src/db';
import { resetRateLimits } from '../src/lib/rate-limit';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
const LABEL_PREFIX = `pricing-control-${Date.now().toString(36)}`;
let originalDiscountsEnabled = true;
let disabledPolicyIds: string[] = [];

async function setDiscountsEnabled(enabled: boolean) {
  await sql`update subscription_pricing_config set discounts_enabled = ${enabled} where id`;
}

type Plan = {
  id: string;
  base_price_monthly: number;
  price_monthly: number;
  pricing: {
    version: string;
    listAmount: number;
    amount: number;
    holdAmount: number;
    priceSource: string;
    discountAmount: number;
    discountCode: string | null;
    discountLabel: string | null;
  };
};

async function inject(
  method: InjectOptions['method'],
  url: string,
  token: string,
  payload?: InjectOptions['payload'],
) {
  return (await getApp()).inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload }),
    headers: auth(token),
  });
}

async function planFor(token: string, kind = 'owner'): Promise<Plan> {
  const response = await inject('GET', `/api/account/plans?kind=${kind}`, token);
  expect(response.statusCode, response.body).toBe(200);
  return response.json().plans.find((plan: Plan) => plan.id === 'premium');
}

async function buy(token: string, plan: Plan) {
  return inject('POST', '/api/account/subscription/mock-pay', token, {
    planId: plan.id,
    quote: plan.pricing,
  });
}

describe('admin pricing control and discount policies', () => {
  let admin = { id: '', email: '', token: '' };

  beforeAll(async () => {
    admin = await createUser(`pricing-admin-${randomUUID()}@attndio.test`);
    ids.userIds.push(admin.id);
    await sql`update profiles set is_admin = true where id = ${admin.id}`;
    // Isolate the band/catalog tests from any policy that happens to exist.
    const [row] = await sql<{ discounts_enabled: boolean }[]>`
      select discounts_enabled from subscription_pricing_config where id`;
    originalDiscountsEnabled = row?.discounts_enabled ?? true;
    await setDiscountsEnabled(false);
    // Isolate from policies left behind by an interrupted run or dev data.
    const policies = await sql<{ id: string }[]>`
      select id from subscription_discounts where enabled`;
    disabledPolicyIds = policies.map((policy) => policy.id);
    if (disabledPolicyIds.length) {
      await sql`update subscription_discounts set enabled = false where id in ${sql(disabledPolicyIds)}`;
    }
  });

  beforeEach(() => resetRateLimits());

  afterAll(async () => {
    await sql`delete from subscription_discount_redemptions
      where discount_id in (select id from subscription_discounts where label like ${`${LABEL_PREFIX}%`})`;
    await sql`delete from subscription_discounts where label like ${`${LABEL_PREFIX}%`}`;
    if (disabledPolicyIds.length) {
      await sql`update subscription_discounts set enabled = true where id in ${sql(disabledPolicyIds)}`;
    }
    await setDiscountsEnabled(originalDiscountsEnabled);
    await sql`delete from subscription_price_overrides where label = 'pricing-control-test'`;
    await sql`update subscription_plans set price_monthly = 20 where id = 'premium'`;
    await sql`update subscription_price_bands set coefficient = 0.7 where id = 'upper_middle'`;
    await sql`insert into subscription_price_band_countries (country_code, band_id)
      values ('AM', 'upper_middle') on conflict (country_code) do update set band_id = 'upper_middle'`;
    await cleanupFixture(ids);
    await closeApp();
  });

  it('rejects non-admin access', async () => {
    const user = await createUser(`pricing-user-${randomUUID()}@attndio.test`);
    ids.userIds.push(user.id);
    const response = await inject('GET', '/api/admin/pricing', user.token);
    expect(response.statusCode).toBe(403);
  });

  it('changes a regional coefficient without a deploy and returns a new version', async () => {
    const before = await inject('GET', '/api/admin/pricing', admin.token);
    expect(before.statusCode).toBe(200);
    const snapshot = before.json();
    expect(snapshot.bands.some((band: { id: string }) => band.id === 'upper_middle')).toBe(true);

    const user = await createUser(`pricing-band-${randomUUID()}@attndio.test`);
    ids.userIds.push(user.id);
    await selectRegion(user.token, 'AM');
    expect((await planFor(user.token)).price_monthly).toBe(14);

    const bands = snapshot.bands.map((band: { id: string; coefficient: number }) =>
      band.id === 'upper_middle' ? { ...band, coefficient: 0.6 } : band,
    );
    const updated = await inject('PUT', '/api/admin/pricing/bands', admin.token, {
      bands,
      countryBands: snapshot.countryBands,
    });
    expect(updated.statusCode, updated.body).toBe(200);
    expect(updated.json().version).not.toBe(snapshot.version);
    expect((await planFor(user.token)).price_monthly).toBe(12);

    await inject('PUT', '/api/admin/pricing/bands', admin.token, {
      bands: snapshot.bands,
      countryBands: snapshot.countryBands,
    });
    expect((await planFor(user.token)).price_monthly).toBe(14);
  });

  it('changes a catalog price and bumps the policy version', async () => {
    const user = await createUser(`pricing-catalog-${randomUUID()}@attndio.test`);
    ids.userIds.push(user.id);
    await selectRegion(user.token, 'US');
    const before = await inject('GET', '/api/admin/pricing', admin.token);
    expect(before.statusCode).toBe(200);
    expect((await planFor(user.token)).price_monthly).toBe(20);

    const changed = await inject('PUT', '/api/admin/pricing/plans', admin.token, {
      plans: [{ id: 'premium', priceMonthly: 21 }],
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json().version).not.toBe(before.json().version);
    expect((await planFor(user.token)).price_monthly).toBe(21);

    await inject('PUT', '/api/admin/pricing/plans', admin.token, {
      plans: [{ id: 'premium', priceMonthly: 20 }],
    });
    expect((await planFor(user.token)).price_monthly).toBe(20);
  });

  it('applies a fixed country override above the band price and can disable it', async () => {
    const created = await inject('POST', '/api/admin/pricing/overrides', admin.token, {
      planId: 'premium',
      countryCode: 'GE',
      amount: 5,
      label: 'pricing-control-test',
    });
    expect(created.statusCode, created.body).toBe(200);

    const user = await createUser(`pricing-override-${randomUUID()}@attndio.test`);
    ids.userIds.push(user.id);
    await selectRegion(user.token, 'GE');
    const plan = await planFor(user.token);
    expect(plan.price_monthly).toBe(5);
    expect(plan.pricing.priceSource).toBe('override');
    expect(plan.pricing.holdAmount).toBe(20);

    const disabled = await inject(
      'PATCH',
      `/api/admin/pricing/overrides/${created.json().id}`,
      admin.token,
      { enabled: false },
    );
    expect(disabled.statusCode).toBe(200);
    expect((await planFor(user.token)).pricing.priceSource).toBe('band');
    await inject('DELETE', `/api/admin/pricing/overrides/${created.json().id}`, admin.token);
  });

  it('applies a matching policy automatically and enforces only its global cap', async () => {
    await setDiscountsEnabled(true);
    const label = `${LABEL_PREFIX}-cap`;
    const created = await inject('POST', '/api/admin/pricing/discounts', admin.token, {
      label,
      kind: 'percent',
      value: 20,
      planId: 'premium',
      subscriptionKind: 'owner',
      maxRedemptions: 1,
      enabled: true,
    });
    expect(created.statusCode, created.body).toBe(200);
    const [policy] = await sql<{ id: string; code: string }[]>`
      select id, code from subscription_discounts where label = ${label}`;

    const first = await createUser(`pricing-discount-a-${randomUUID()}@attndio.test`);
    ids.userIds.push(first.id);
    await selectRegion(first.token, 'US');
    const plan = await planFor(first.token, 'owner');
    expect(plan.price_monthly).toBe(16);
    expect(plan.pricing.discountAmount).toBe(4);
    expect(plan.pricing.discountCode).toBe(policy.code);

    const bought = await buy(first.token, plan);
    expect(bought.statusCode, bought.body).toBe(200);
    const [intent] = await sql<
      {
        amount: string;
        pricing_list_amount: string;
        discount_code: string;
        discount_amount: string;
      }[]
    >`select amount, pricing_list_amount, discount_code, discount_amount
      from payment_intents where user_id = ${first.id} and status = 'completed'
      order by created_at desc limit 1`;
    expect(Number(intent.amount)).toBe(16);
    expect(Number(intent.pricing_list_amount)).toBe(20);
    expect(intent.discount_code).toBe(policy.code);
    expect(Number(intent.discount_amount)).toBe(4);
    const [redemption] = await sql<{ status: string }[]>`
      select status from subscription_discount_redemptions where discount_id = ${policy.id}`;
    expect(redemption.status).toBe('completed');

    // The cap is global, not per account: a different account sees no discount.
    const second = await createUser(`pricing-discount-b-${randomUUID()}@attndio.test`);
    ids.userIds.push(second.id);
    await selectRegion(second.token, 'US');
    const noDiscount = await planFor(second.token, 'owner');
    expect(noDiscount.price_monthly).toBe(20);
    expect(noDiscount.pricing.discountAmount).toBe(0);
    await setDiscountsEnabled(false);
  });

  it('applies a country-restricted policy only in its countries', async () => {
    await setDiscountsEnabled(true);
    const label = `${LABEL_PREFIX}-country`;
    const created = await inject('POST', '/api/admin/pricing/discounts', admin.token, {
      label,
      kind: 'amount',
      value: 2,
      countryCodes: ['AM'],
      enabled: true,
    });
    expect(created.statusCode, created.body).toBe(200);

    const outside = await createUser(`pricing-country-us-${randomUUID()}@attndio.test`);
    ids.userIds.push(outside.id);
    await selectRegion(outside.token, 'US');
    const usPlan = await planFor(outside.token);
    expect(usPlan.price_monthly).toBe(20);
    expect(usPlan.pricing.discountAmount).toBe(0);

    const inside = await createUser(`pricing-country-am-${randomUUID()}@attndio.test`);
    ids.userIds.push(inside.id);
    await selectRegion(inside.token, 'AM');
    const amPlan = await planFor(inside.token);
    // AM uses the upper-middle band: 20 * 0.7 = 14, minus 2 = 12.
    expect(amPlan.pricing.listAmount).toBe(14);
    expect(amPlan.price_monthly).toBe(12);
    expect(amPlan.pricing.discountAmount).toBe(2);
    await setDiscountsEnabled(false);
  });

  it('stops every policy when the global switch is off', async () => {
    await setDiscountsEnabled(true);
    const label = `${LABEL_PREFIX}-switch`;
    const created = await inject('POST', '/api/admin/pricing/discounts', admin.token, {
      label,
      kind: 'percent',
      value: 50,
      enabled: true,
    });
    expect(created.statusCode, created.body).toBe(200);

    const user = await createUser(`pricing-switch-${randomUUID()}@attndio.test`);
    ids.userIds.push(user.id);
    await selectRegion(user.token, 'US');
    expect((await planFor(user.token)).price_monthly).toBe(10);

    const off = await inject('PATCH', '/api/admin/pricing/config', admin.token, {
      discountsEnabled: false,
    });
    expect(off.statusCode, off.body).toBe(200);
    expect((await planFor(user.token)).price_monthly).toBe(20);

    await setDiscountsEnabled(true);
    expect((await planFor(user.token)).price_monthly).toBe(10);
    await setDiscountsEnabled(false);
  });
});
