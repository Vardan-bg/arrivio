import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { cleanupFixture, closeApp, createUser, getApp } from './helpers';
import { sql } from '../src/db';
import { hasFeature } from '../src/lib/entitlements';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('subscription plan promise alignment (J9)', () => {
  let freeUserId = '';
  let premiumUserId = '';

  beforeAll(async () => {
    await getApp();
    const free = await createUser(`consumer-free-${Date.now()}@attndio.test`);
    ids.userIds.push(free.id);
    freeUserId = free.id;

    const premium = await createUser(`consumer-premium-${Date.now()}@attndio.test`);
    ids.userIds.push(premium.id);
    premiumUserId = premium.id;
    await sql`insert into account_subscriptions (owner_id, kind, plan_id, started_at, expires_at)
      values (${premium.id}, 'consumer', 'consumer_premium', now(), now() + interval '30 days')
      on conflict (owner_id, kind) do update set plan_id = 'consumer_premium',
        started_at = now(), expires_at = now() + interval '30 days'`;
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('does not sell retired forecast flags or "Personal forecast" copy', async () => {
    const rows = await sql<
      { id: string; features: Record<string, unknown>; feature_list: string[] }[]
    >`select id, features, feature_list from subscription_plans`;
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.features, row.id).not.toHaveProperty('forecast_basic');
      expect(row.features, row.id).not.toHaveProperty('forecast_personal');
      expect(row.feature_list.join(' '), row.id).not.toMatch(/forecast/i);
    }
  });

  it('gates the advertised consumer features to an active Personal plan', async () => {
    expect(await hasFeature(freeUserId, 'consumer', 'reminders')).toBe(false);
    expect(await hasFeature(freeUserId, 'consumer', 'freed_slots')).toBe(false);

    expect(await hasFeature(premiumUserId, 'consumer', 'reminders')).toBe(true);
    expect(await hasFeature(premiumUserId, 'consumer', 'freed_slots')).toBe(true);
    expect(await hasFeature(premiumUserId, 'consumer', 'freed_slots_auto')).toBe(true);
  });
});
