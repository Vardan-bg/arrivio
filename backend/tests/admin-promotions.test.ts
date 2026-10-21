import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { auth, cleanupFixture, closeApp, createUser, fixtureToken, getApp, registerUser } from './helpers';
import { sql } from '../src/db';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
const createdCampaignIds: string[] = [];
let originalCampaigns: { id: string; enabled: boolean }[] = [];

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@arrivio.test`;
}

async function createCampaign(payload: Record<string, unknown>) {
  const app = await getApp();
  const res = await app.inject({
    method: 'POST',
    url: '/api/admin/promotions',
    payload,
    headers: auth(fixtureToken(adminEmail)),
  });
  if (res.statusCode === 201) {
    const id = (res.json() as { campaign: { id: string } }).campaign.id;
    createdCampaignIds.push(id);
    return { status: res.statusCode, body: res.json() as Record<string, unknown>, id };
  }
  return { status: res.statusCode, body: res.json() as Record<string, unknown>, id: null };
}

let adminEmail = '';

describe('admin promotion campaigns', () => {
  beforeAll(async () => {
    await getApp();
    originalCampaigns = await sql<{ id: string; enabled: boolean }[]>`
      select id, enabled from subscription_promotion_campaigns order by created_at`;
    adminEmail = uniqueEmail('promo-admin');
    const admin = await createUser(adminEmail);
    ids.userIds.push(admin.id);
    await sql`update profiles set is_admin = true where id = ${admin.id}`;
  });

  afterAll(async () => {
    if (createdCampaignIds.length) {
      await sql`delete from subscription_promotion_campaigns where id in ${sql(createdCampaignIds)}`;
    }
    for (const campaign of originalCampaigns) {
      await sql`
        update subscription_promotion_campaigns set enabled = ${campaign.enabled}
        where id = ${campaign.id}`;
    }
    await cleanupFixture(ids);
    await closeApp();
  });

  it('is admin-only', async () => {
    const app = await getApp();
    const user = await createUser(uniqueEmail('promo-nonadmin'));
    ids.userIds.push(user.id);
    const token = fixtureToken(user.email);
    const list = await app.inject({
      method: 'GET',
      url: '/api/admin/promotions',
      headers: auth(token),
    });
    expect(list.statusCode).toBe(403);
    const create = await app.inject({
      method: 'POST',
      url: '/api/admin/promotions',
      headers: auth(token),
      payload: {
        label: 'Nope',
        kind: 'consumer',
        planId: 'consumer_premium',
        delayDays: 1,
        durationDays: 10,
      },
    });
    expect(create.statusCode).toBe(403);
  });

  it('validates kind, plan, ranges and lengths', async () => {
    const app = await getApp();
    const base = {
      label: 'Bad',
      kind: 'consumer',
      planId: 'consumer_premium',
      delayDays: 3,
      durationDays: 50,
    };
    const cases: [Record<string, unknown>, string][] = [
      [{ ...base, kind: 'enterprise' }, 'invalid_kind'],
      [{ ...base, planId: 'premium' }, 'invalid_plan'],
      [{ ...base, delayDays: -1 }, 'invalid_delay'],
      [{ ...base, delayDays: 1.5 }, 'invalid_delay'],
      [{ ...base, durationDays: 0 }, 'invalid_duration'],
      [{ ...base, label: '   ' }, 'invalid_label'],
      [{ ...base, title: 'x'.repeat(201) }, 'invalid_title'],
      [{ ...base, body: 'x'.repeat(1001) }, 'invalid_body'],
    ];
    for (const [payload, error] of cases) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/admin/promotions',
        headers: auth(fixtureToken(adminEmail)),
        payload,
      });
      expect(res.statusCode, `${error}: ${res.body}`).toBe(400);
      expect((res.json() as { error: string }).error).toBe(error);
    }
  });

  it('creates, edits, disables and removes a campaign', async () => {
    const app = await getApp();
    const created = await createCampaign({
      label: 'Draft gift',
      kind: 'owner',
      planId: 'premium',
      delayDays: 4,
      durationDays: 20,
      title: 'A gift for {{plan}}',
      enabled: false,
    });
    expect(created.status).toBe(201);
    expect(created.body.campaign).toMatchObject({
      label: 'Draft gift',
      kind: 'owner',
      plan_id: 'premium',
      delay_days: 4,
      duration_days: 20,
      enabled: false,
    });

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/admin/promotions/${created.id}`,
      headers: auth(fixtureToken(adminEmail)),
      payload: { label: 'Live gift', delayDays: 2 },
    });
    expect(updated.statusCode).toBe(200);
    expect((updated.json() as { campaign: { label: string; delay_days: number } }).campaign)
      .toMatchObject({ label: 'Live gift', delay_days: 2 });

    const list = await app.inject({
      method: 'GET',
      url: '/api/admin/promotions',
      headers: auth(fixtureToken(adminEmail)),
    });
    const campaigns = (list.json() as { campaigns: { id: string; plan_name: string }[] })
      .campaigns;
    expect(campaigns.find((c) => c.id === created.id)?.plan_name).toBe('Premium');

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/admin/promotions/${created.id}`,
      headers: auth(fixtureToken(adminEmail)),
    });
    expect(removed.statusCode).toBe(200);
    const missing = await app.inject({
      method: 'DELETE',
      url: `/api/admin/promotions/${created.id}`,
      headers: auth(fixtureToken(adminEmail)),
    });
    expect(missing.statusCode).toBe(404);
  });

  it('uses the live campaign for new accounts and stops a pending gift when disabled', async () => {
    const app = await getApp();
    const campaign = await createCampaign({
      label: 'Five-day personal gift',
      kind: 'consumer',
      planId: 'consumer_premium',
      delayDays: 2,
      durationDays: 5,
      title: 'Welcome to {{plan}}',
      body: 'Open the app in {{count}} days for {{duration}} free days.',
      enabled: true,
    });
    expect(campaign.status).toBe(201);

    // One enabled campaign per kind: the seeded personal campaign is off.
    const active = await sql<{ id: string; enabled: boolean }[]>`
      select id, enabled from subscription_promotion_campaigns where kind = 'consumer'`;
    expect(active.filter((c) => c.enabled).map((c) => c.id)).toEqual([campaign.id]);

    // Account A: the campaign's plan/delay/duration are used on entry.
    const emailA = uniqueEmail('promo-live-a');
    const userA = await registerUser(emailA);
    ids.userIds.push(userA.id);
    const pendingA = await app.inject({
      method: 'GET',
      url: '/api/account/promo',
      headers: auth(userA.token),
    });
    const promoA = (pendingA.json() as {
      promotions: {
        plan_id: string;
        plan_name: string;
        campaign_id: string;
        custom_title: string;
        custom_body: string;
        duration_days: number;
      }[];
    }).promotions[0];
    expect(promoA).toMatchObject({
      plan_id: 'consumer_premium',
      plan_name: 'Personal',
      campaign_id: campaign.id,
      custom_title: 'Welcome to {{plan}}',
      custom_body: 'Open the app in {{count}} days for {{duration}} free days.',
      duration_days: 5,
    });

    await sql`
      update subscription_promotions set grant_at = now() - interval '1 minute'
      where owner_id = ${userA.id} and kind = 'consumer'`;
    await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(userA.token) });
    const granted = await sql<{ plan_id: string; started_at: Date; expires_at: Date }[]>`
      select plan_id, started_at, expires_at from account_subscriptions
      where owner_id = ${userA.id} and kind = 'consumer'`;
    expect(granted[0].plan_id).toBe('consumer_premium');
    const days =
      (new Date(granted[0].expires_at).getTime() - new Date(granted[0].started_at).getTime()) /
      86400000;
    expect(Math.round(days)).toBe(5);

    // Account B: disabling the campaign stops a gift that is still pending.
    const emailB = uniqueEmail('promo-live-b');
    const userB = await registerUser(emailB);
    ids.userIds.push(userB.id);
    const disabled = await app.inject({
      method: 'PATCH',
      url: `/api/admin/promotions/${campaign.id}`,
      headers: auth(fixtureToken(adminEmail)),
      payload: { enabled: false },
    });
    expect(disabled.statusCode).toBe(200);
    await sql`
      update subscription_promotions set grant_at = now() - interval '1 minute'
      where owner_id = ${userB.id} and kind = 'consumer'`;
    await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(userB.token) });

    const pending = await sql<{ cancelled_at: Date | null }[]>`
      select cancelled_at from subscription_promotions
      where owner_id = ${userB.id} and kind = 'consumer'`;
    expect(pending[0].cancelled_at).not.toBeNull();
    const subB = await sql<{ plan_id: string }[]>`
      select plan_id from account_subscriptions
      where owner_id = ${userB.id} and kind = 'consumer'`;
    expect(subB[0].plan_id).toBe('consumer_free');
  });
});
