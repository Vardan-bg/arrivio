import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { sql } from '../src/db';

it('adds private bank evidence without treating existing locations or paid snapshots as verified', async () => {
  const schema = 'bank_proof_' + randomUUID().replaceAll('-', '');
  const source = readFileSync(
    resolve(__dirname, '../../supabase/migrations/20261107000300_bank_billing_country.sql'),
    'utf8',
  );
  await expect(
    sql.begin(async (tx) => {
      await tx.unsafe('create schema ' + schema);
      await tx.unsafe(`
      create table ${schema}.profiles (id uuid primary key);
      create table ${schema}.payment_intents (id uuid primary key, amount numeric);
      create table ${schema}.account_regions (owner_id uuid primary key, country_code text);
      create table ${schema}.account_subscriptions (owner_id uuid, expires_at timestamptz, paid_pricing jsonb);
      insert into ${schema}.profiles values ('00000000-0000-4000-8000-000000000001');
      insert into ${schema}.account_regions values ('00000000-0000-4000-8000-000000000001', 'IN');
      insert into ${schema}.payment_intents values (gen_random_uuid(), 14);
      insert into ${schema}.account_subscriptions values ('00000000-0000-4000-8000-000000000001', '2099-01-01T00:00:00Z', '{"countryCode":"AM","amount":14}');
    `);
      await tx.unsafe(source.replaceAll('public.', schema + '.'));
      expect(
        await tx.unsafe('select * from ' + schema + '.account_billing_countries'),
      ).toHaveLength(0);
      const [payment] = await tx.unsafe('select amount from ' + schema + '.payment_intents');
      expect(Number(payment.amount)).toBe(14);
      const [sub] = await tx.unsafe('select * from ' + schema + '.account_subscriptions');
      expect(new Date(sub.expires_at).toISOString()).toBe('2099-01-01T00:00:00.000Z');
      expect(sub.paid_pricing).toEqual({ countryCode: 'AM', amount: 14 });
      const [table] =
        await tx`select relrowsecurity from pg_class where oid = ${schema + '.account_billing_countries'}::regclass`;
      expect(table.relrowsecurity).toBe(true);
      throw new Error('rollback bank migration proof');
    }),
  ).rejects.toThrow('rollback bank migration proof');
  const [removed] = await sql`select to_regnamespace(${schema}) as name`;
  expect(removed.name).toBeNull();
});
