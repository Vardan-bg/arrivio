import { afterAll, describe, expect, it } from 'vitest';

import { auth, cleanupFixture, closeApp, getApp, registerUser } from './helpers';
import { sql } from '../src/db';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@arrivio.test`;
}

async function forceDue(userId: string, kind = 'consumer'): Promise<void> {
  await sql`
    update subscription_promotions set grant_at = now() - interval '1 minute'
    where owner_id = ${userId} and kind = ${kind}`;
}

describe('delayed welcome gift', () => {
  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('starts the 3-day clock on signup and grants the highest consumer plan on the due entry', async () => {
    const app = await getApp();
    const email = uniqueEmail('promo-consumer');
    const user = await registerUser(email);
    ids.userIds.push(user.id);

    const created = await sql<{
      kind: string;
      plan_id: string;
      grant_at: Date;
      granted_at: Date | null;
    }[]>`
      select kind, plan_id, grant_at, granted_at from subscription_promotions
      where owner_id = ${user.id}`;
    expect(created).toHaveLength(1);
    expect(created[0].kind).toBe('consumer');
    expect(created[0].plan_id).toBe('consumer_pro');
    expect(created[0].granted_at).toBeNull();
    const delayDays = (new Date(created[0].grant_at).getTime() - Date.now()) / 86400000;
    expect(delayDays).toBeGreaterThan(2.9);
    expect(delayDays).toBeLessThan(3.1);

    // Before the due day the plan stays free, but the client can explain the gift.
    const pending = await app.inject({
      method: 'GET',
      url: '/api/account/promo',
      headers: auth(user.token),
    });
    expect(pending.statusCode).toBe(200);
    const pendingBody = pending.json() as {
      promotions: { kind: string; plan_name: string; granted_at: string | null }[];
    };
    expect(pendingBody.promotions[0].plan_name).toBe('Pro');
    expect(pendingBody.promotions[0].granted_at).toBeNull();

    await forceDue(user.id);
    const entry = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: auth(user.token),
    });
    expect(entry.statusCode).toBe(200);

    const granted = await sql<{
      plan_id: string;
      started_at: Date | null;
      expires_at: Date | null;
    }[]>`
      select plan_id, started_at, expires_at from account_subscriptions
      where owner_id = ${user.id} and kind = 'consumer'`;
    expect(granted[0].plan_id).toBe('consumer_pro');
    const durationDays =
      (new Date(granted[0].expires_at!).getTime() - new Date(granted[0].started_at!).getTime()) /
      86400000;
    expect(durationDays).toBeGreaterThan(49.9);
    expect(durationDays).toBeLessThan(50.1);

    // Entitlements follow the gifted plan immediately.
    const subscription = await app.inject({
      method: 'GET',
      url: '/api/account/subscription?kind=consumer',
      headers: auth(user.token),
    });
    const subBody = subscription.json() as {
      subscription: { plan_id: string };
      features: Record<string, boolean>;
    };
    expect(subBody.subscription.plan_id).toBe('consumer_pro');
    expect(subBody.features.client_export).toBe(true);

    // The gift is granted once; another entry must not restart the 50 days.
    const before = new Date(granted[0].expires_at!).getTime();
    await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(user.token) });
    const again = await sql<{ expires_at: Date }[]>`
      select expires_at from account_subscriptions
      where owner_id = ${user.id} and kind = 'consumer'`;
    expect(new Date(again[0].expires_at).getTime()).toBe(before);
  });

  it('gives an organization the highest owner plan as well', async () => {
    const app = await getApp();
    const email = uniqueEmail('promo-owner');
    const user = await registerUser(email, { isOwner: true });
    ids.userIds.push(user.id);

    const rows = await sql<{ kind: string; plan_id: string }[]>`
      select kind, plan_id from subscription_promotions
      where owner_id = ${user.id} order by kind`;
    expect(rows).toEqual([
      { kind: 'consumer', plan_id: 'consumer_pro' },
      { kind: 'owner', plan_id: 'premium' },
    ]);

    await forceDue(user.id, 'owner');
    await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(user.token) });

    const sub = await sql<{ plan_id: string; expires_at: Date | null }[]>`
      select plan_id, expires_at from account_subscriptions
      where owner_id = ${user.id} and kind = 'owner'`;
    expect(sub[0].plan_id).toBe('premium');
    expect(sub[0].expires_at).not.toBeNull();
  });

  it('does not override a paid plan bought before the gift is due', async () => {
    const app = await getApp();
    const email = uniqueEmail('promo-paid');
    const user = await registerUser(email, { isOwner: true });
    ids.userIds.push(user.id);

    const paidUntil = new Date(Date.now() + 30 * 86400000);
    await sql`
      update account_subscriptions set
        plan_id = 'premium', commission_rate = 0.02, flat_fee = 0.30,
        started_at = now(), expires_at = ${paidUntil.toISOString()}
      where owner_id = ${user.id} and kind = 'owner'`;
    await forceDue(user.id, 'owner');
    await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(user.token) });

    const sub = await sql<{ plan_id: string; expires_at: Date }[]>`
      select plan_id, expires_at from account_subscriptions
      where owner_id = ${user.id} and kind = 'owner'`;
    expect(sub[0].plan_id).toBe('premium');
    // The paid 30-day window survives; the 50-day gift did not replace it.
    expect(Math.round((new Date(sub[0].expires_at).getTime() - Date.now()) / 86400000)).toBe(30);

    const promo = await sql<{ cancelled_at: Date | null }[]>`
      select cancelled_at from subscription_promotions
      where owner_id = ${user.id} and kind = 'owner'`;
    expect(promo[0].cancelled_at).not.toBeNull();
  });

  it('puts the account back on the free plan when the gift ends', async () => {
    const app = await getApp();
    const email = uniqueEmail('promo-ended');
    const user = await registerUser(email);
    ids.userIds.push(user.id);

    await forceDue(user.id);
    await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(user.token) });

    const ended = new Date(Date.now() - 60000);
    await sql`
      update subscription_promotions set
        granted_at = now() - interval '51 days', expires_at = ${ended.toISOString()}
      where owner_id = ${user.id} and kind = 'consumer'`;
    await sql`
      update account_subscriptions set expires_at = ${ended.toISOString()}
      where owner_id = ${user.id} and kind = 'consumer'`;

    await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(user.token) });

    const sub = await sql<{ plan_id: string; expires_at: Date | null }[]>`
      select plan_id, expires_at from account_subscriptions
      where owner_id = ${user.id} and kind = 'consumer'`;
    expect(sub[0].plan_id).toBe('consumer_free');
    expect(sub[0].expires_at).toBeNull();
  });
});
