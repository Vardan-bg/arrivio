import type { ISql } from 'postgres';

import { sql } from '../db';
import {
  type PricingBand,
  type SubscriptionDiscount,
  type SubscriptionPricingConfig,
  type SubscriptionPriceOverride,
} from '../shared/subscription-pricing';

type ConfigRow = { version: string; discounts_enabled: boolean };
type BandRow = {
  id: string;
  label: string;
  coefficient: number | string;
  is_default: boolean;
  sort_order: number;
};
type CountryRow = { country_code: string; band_id: string };
type OverrideRow = {
  id: string;
  plan_id: string;
  country_code: string | null;
  amount: number | string;
  label: string | null;
  starts_at: string | null;
  ends_at: string | null;
  enabled: boolean;
  updated_at: string;
};
type DiscountRow = {
  id: string;
  code: string;
  label: string | null;
  kind: 'percent' | 'amount';
  value: number | string;
  plan_id: string | null;
  subscription_kind: 'owner' | 'consumer' | null;
  country_codes: string[] | null;
  starts_at: string | null;
  ends_at: string | null;
  max_redemptions: number | null;
  priority: number;
  enabled: boolean;
  redemptions?: number;
};

const DISCOUNT_CODE = /^[A-Z0-9_-]{2,40}$/;

export function normalizeDiscountCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return DISCOUNT_CODE.test(code) ? code : null;
}

/** Load the whole policy. These tables are tiny; one query per table. */
export async function loadSubscriptionPricingConfig(
  tx: ISql = sql,
): Promise<SubscriptionPricingConfig> {
  const [configRows, bands, countries, overrides] = await Promise.all([
    tx<ConfigRow[]>`select version, discounts_enabled from subscription_pricing_config where id`,
    tx<BandRow[]>`select id, label, coefficient, is_default, sort_order
      from subscription_price_bands order by sort_order, id`,
    tx<CountryRow[]>`select country_code, band_id from subscription_price_band_countries`,
    tx<OverrideRow[]>`select id, plan_id, country_code, amount, label, starts_at, ends_at, enabled,
        updated_at
      from subscription_price_overrides where enabled order by created_at desc`,
  ]);
  return {
    version: configRows[0]?.version ?? 'unavailable',
    discountsEnabled: configRows[0]?.discounts_enabled ?? true,
    bands: bands.map((row): PricingBand => ({
      id: row.id,
      label: row.label,
      coefficient: Number(row.coefficient),
      isDefault: row.is_default,
      sortOrder: row.sort_order,
    })),
    countryBands: Object.fromEntries(countries.map((row) => [row.country_code, row.band_id])),
    overrides: overrides.map((row): SubscriptionPriceOverride => ({
      id: row.id,
      planId: row.plan_id,
      countryCode: row.country_code,
      amount: Number(row.amount),
      label: row.label,
      startsAt: row.starts_at ? new Date(row.starts_at).toISOString() : null,
      endsAt: row.ends_at ? new Date(row.ends_at).toISOString() : null,
      enabled: row.enabled,
      updatedAt: new Date(row.updated_at).toISOString(),
    })),
  };
}

function toDiscount(row: DiscountRow): SubscriptionDiscount {
  return {
    id: row.id,
    code: row.code,
    label: row.label,
    kind: row.kind,
    value: Number(row.value),
    planId: row.plan_id,
    subscriptionKind: row.subscription_kind,
    countryCodes: row.country_codes ?? [],
    startsAt: row.starts_at ? new Date(row.starts_at).toISOString() : null,
    endsAt: row.ends_at ? new Date(row.ends_at).toISOString() : null,
    maxRedemptions: row.max_redemptions,
    priority: row.priority,
    enabled: row.enabled,
    redemptions: row.redemptions,
  };
}

/** All discount policies plus their current global redemption counts. */
export async function loadDiscountPolicies(tx: ISql = sql): Promise<SubscriptionDiscount[]> {
  const rows = await tx<DiscountRow[]>`
    select d.id, d.code, d.label, d.kind, d.value, d.plan_id, d.subscription_kind,
      d.country_codes, d.starts_at, d.ends_at, d.max_redemptions, d.priority, d.enabled,
      (select count(*)::int from subscription_discount_redemptions r
        where r.discount_id = d.id and r.status in ('reserved', 'completed')) as redemptions
    from subscription_discounts d`;
  return rows.map(toDiscount);
}

/**
 * Reserve one use of a policy for a freshly created intent. Caller holds the
 * account lock. Only the optional global cap is enforced; there is no
 * per-account limit. The discount lock serializes concurrent reservations and
 * the unique (discount_id, payment_intent_id) index makes retries idempotent.
 */
export async function reserveDiscount(
  tx: ISql,
  input: {
    discount: SubscriptionDiscount;
    userId: string;
    intentId: string;
    amount: number;
  },
): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtextextended(${`discount:${input.discount.id}`}, 0))`;
  if (input.discount.maxRedemptions != null) {
    // Reservations older than one hour belong to abandoned checkouts (checkout
    // TTL is 30 min); release them so they do not consume the cap.
    await tx`update subscription_discount_redemptions set status = 'released'
      where discount_id = ${input.discount.id} and status = 'reserved'
        and created_at < now() - interval '1 hour'`;
    const [total] = await tx<{ used: number }[]>`
      select count(*)::int as used from subscription_discount_redemptions
      where discount_id = ${input.discount.id} and status in ('reserved', 'completed')`;
    // Re-evaluate under the lock: another checkout may have consumed the last use.
    if (Number(total?.used ?? 0) >= input.discount.maxRedemptions) {
      throw new Error('discount_limit_reached');
    }
  }
  await tx`
    insert into subscription_discount_redemptions
      (discount_id, owner_id, payment_intent_id, code, amount, status)
    values (${input.discount.id}, ${input.userId}, ${input.intentId},
      ${input.discount.code}, ${input.amount}, 'reserved')
    on conflict do nothing`;
}

export async function completeDiscountRedemption(tx: ISql, intentId: string): Promise<void> {
  await tx`update subscription_discount_redemptions set status = 'completed', completed_at = now()
    where payment_intent_id = ${intentId} and status = 'reserved'`;
}

export async function releaseDiscountRedemption(tx: ISql, intentId: string): Promise<void> {
  await tx`update subscription_discount_redemptions set status = 'released'
    where payment_intent_id = ${intentId} and status = 'reserved'`;
}
