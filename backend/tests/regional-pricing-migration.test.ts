import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

import { sql } from '../src/db';

it('applies the final migration to legacy rows without rewriting plans, amounts or access dates', async () => {
  const schema = 'regional_proof_' + randomUUID().replaceAll('-', '');
  const source = readFileSync(
    resolve(
      __dirname,
      '../../supabase/migrations/20261107000100_regional_subscription_pricing.sql',
    ),
    'utf8',
  );
  await expect(
    sql.begin(async (tx) => {
      await tx.unsafe('create schema ' + schema);
      await tx.unsafe(`
      create table ${schema}.profiles (id uuid primary key);
      create table ${schema}.subscription_plans (id text primary key, price_monthly numeric(10,2));
      create table ${schema}.account_subscriptions (owner_id uuid, plan_id text, expires_at timestamptz);
      create table ${schema}.payment_intents (id uuid, amount numeric(10,2), currency text, plan_id text, queue_id uuid);
      insert into ${schema}.subscription_plans values ('premium', 99.00);
      insert into ${schema}.account_subscriptions values (gen_random_uuid(), 'premium', '2099-12-31T12:00:00Z');
      insert into ${schema}.payment_intents values (gen_random_uuid(), 99.00, 'USD', 'premium', null);
    `);
      await tx.unsafe(source.replaceAll('public.', schema + '.'));
      const [plan] = await tx.unsafe('select * from ' + schema + '.subscription_plans');
      const [payment] = await tx.unsafe('select * from ' + schema + '.payment_intents');
      const [subscription] = await tx.unsafe('select * from ' + schema + '.account_subscriptions');
      expect(Number(plan.price_monthly)).toBe(99);
      expect(Number(payment.amount)).toBe(99);
      expect(payment.pricing_version).toBeNull();
      expect(subscription.plan_id).toBe('premium');
      expect(new Date(subscription.expires_at).toISOString()).toBe('2099-12-31T12:00:00.000Z');
      expect(subscription.paid_pricing).toBeNull();
      expect(await tx.unsafe('select * from ' + schema + '.account_regions')).toHaveLength(0);
      const [regionTable] = await tx`select relrowsecurity from pg_class
      where oid = ${schema + '.account_regions'}::regclass`;
      expect(regionTable.relrowsecurity).toBe(true);
      throw new Error('rollback regional migration proof');
    }),
  ).rejects.toThrow('rollback regional migration proof');
  const [removed] = await sql`select to_regnamespace(${schema}) as name`;
  expect(removed.name).toBeNull();
});
