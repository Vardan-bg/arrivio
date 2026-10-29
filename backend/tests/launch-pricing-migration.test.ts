import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

import { sql } from '../src/db';

it('changes only launch catalog prices, safely reapplies, and preserves paid periods and pending quotes', async () => {
  const schema = 'launch_prices_' + randomUUID().replaceAll('-', '');
  const source = readFileSync(
    resolve(__dirname, '../../supabase/migrations/20261107000200_launch_subscription_prices.sql'),
    'utf8',
  );
  await expect(
    sql.begin(async (tx) => {
      await tx.unsafe('create schema ' + schema);
      await tx.unsafe(`
      create table ${schema}.subscription_plans (
        id text primary key, kind text, price_monthly numeric(10,2), features jsonb
      );
      insert into ${schema}.subscription_plans values
        ('free', 'owner', 0, '{"forecast_basic":true}'),
        ('consumer_free', 'consumer', 0, '{"forecast_basic":true}'),
        ('premium', 'owner', 99, '{"analytics_premium":true}'),
        ('consumer_premium', 'consumer', 4.99, '{"reminders":true}'),
        ('consumer_pro', 'consumer', 9.99, '{"clients":true}'),
        ('custom', 'owner', 123, '{"custom":true}');
      create table ${schema}.account_subscriptions (plan_id text, expires_at timestamptz, paid_pricing jsonb);
      insert into ${schema}.account_subscriptions values
        ('premium', '2099-12-31T12:00:00Z', '{"amount":69.3,"baseAmount":99,"version":"regional-2026-10-v1"}');
      create table ${schema}.payment_intents (amount numeric(10,2), pricing_version text);
      insert into ${schema}.payment_intents values (69.30, 'regional-2026-10-v1');
    `);
      const subscriptions = await tx.unsafe('select * from ' + schema + '.account_subscriptions');
      const payments = await tx.unsafe('select * from ' + schema + '.payment_intents');
      const features = await tx.unsafe(
        'select id, kind, features from ' + schema + '.subscription_plans order by id',
      );
      for (let attempt = 0; attempt < 2; attempt++) {
        await tx.unsafe(source.replaceAll('public.', schema + '.'));
        const plans = await tx.unsafe(
          'select id, price_monthly from ' + schema + '.subscription_plans order by id',
        );
        expect(Object.fromEntries(plans.map((p) => [p.id, Number(p.price_monthly)]))).toEqual({
          free: 0,
          consumer_free: 0,
          premium: 20,
          consumer_premium: 3,
          consumer_pro: 7,
          custom: 123,
        });
        expect(
          await tx.unsafe(
            'select id, kind, features from ' + schema + '.subscription_plans order by id',
          ),
        ).toEqual(features);
        expect(await tx.unsafe('select * from ' + schema + '.account_subscriptions')).toEqual(
          subscriptions,
        );
        expect(await tx.unsafe('select * from ' + schema + '.payment_intents')).toEqual(payments);
      }
      throw new Error('rollback launch pricing proof');
    }),
  ).rejects.toThrow('rollback launch pricing proof');
  const [removed] = await sql`select to_regnamespace(${schema}) as name`;
  expect(removed.name).toBeNull();
});
