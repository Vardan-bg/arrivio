import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { cleanupFixture, closeApp, createOrg, createQueue, createUser, getApp, login, auth } from './helpers';
import { sql } from '../src/db';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('account subscription (H1-H3)', () => {
  let ownerToken = '';
  let ownerId = '';
  let paidQueueId = '';

  beforeAll(async () => {
    await getApp();
    const owner = await createUser(`owner-sub-${Date.now()}@arrivio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = await login(owner.email);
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
    const { subscription } = res.json() as { subscription: { tier: string; plan_id: string } };
    expect(subscription.tier).toBe('free');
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

  it('mock checkout upgrades the account and applies premium rates to its queues', async () => {
    const app = await getApp();
    const upgrade = await app.inject({
      method: 'POST',
      url: '/api/account/subscription/mock-pay',
      payload: { planId: 'premium' },
      headers: auth(ownerToken),
    });
    expect(upgrade.statusCode, upgrade.body).toBe(200);
    expect((upgrade.json() as { subscription: { tier: string } }).subscription.tier).toBe('premium');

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
    expect((res.json() as { subscription: { tier: string } }).subscription.tier).toBe('free');

    const rows = await sql<{ tier: string }[]>`
      select tier from account_subscriptions where owner_id = ${ownerId}`;
    expect(rows[0].tier).toBe('free');
  });
});
