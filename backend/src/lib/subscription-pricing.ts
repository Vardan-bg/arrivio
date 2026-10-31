import type { ISql } from 'postgres';

import { sql } from '../db';
import { config } from '../config';
import { normalizeBillingCountry, type AccountRegion } from '../shared/subscription-pricing';

export const CHECKOUT_TTL_MINUTES = 30;

/** Region updates and checkout creation share this mutex. */
export async function lockSubscriptionAccount(tx: ISql, userId: string): Promise<void> {
  await tx`select id from profiles where id = ${userId} for update`;
}

export async function getAccountRegion(userId: string, tx: ISql = sql): Promise<AccountRegion> {
  const [row] = await tx<
    { country_code: string; city: string | null; source: 'gps' | 'manual' | 'ip' }[]
  >`
    select country_code, city, source from account_regions where owner_id = ${userId}`;
  return {
    countryCode: row?.country_code ?? null,
    city: row?.city ?? null,
    source: row?.source ?? null,
  };
}

/** Saved payment country comes from bank evidence or an audited admin correction. */
export async function getBillingCountry(userId: string, tx: ISql = sql): Promise<string | null> {
  const [row] = await tx<{ country_code: string }[]>`
    select country_code from account_billing_countries where owner_id = ${userId}
      and (source in ('ameria', 'admin') or ${config.paymentProvider === 'mock'})`;
  return row?.country_code ?? null;
}

/** Saved payment country wins; otherwise use the confirmed region, then a display-only hint.
 * Checkout never supplies a hint: it still requires a confirmed account region.
 */
export async function getSubscriptionPricingCountry(
  userId: string,
  tx: ISql = sql,
  detectedCountry: unknown = null,
): Promise<string | null> {
  return (
    (await getBillingCountry(userId, tx)) ??
    (await getAccountRegion(userId, tx)).countryCode ??
    normalizeBillingCountry(detectedCountry)
  );
}

/** Caller holds the account lock and has verified a successful payment server-side. */
export async function recordBillingCountry(
  tx: ISql,
  userId: string,
  country: string | null,
  source: 'ameria' | 'mock',
  intentId: string,
): Promise<void> {
  const verified = normalizeBillingCountry(country);
  if (!verified) return;
  await tx`insert into account_billing_countries (owner_id, country_code, source, payment_intent_id)
    values (${userId}, ${verified}, ${source}, ${intentId})
    on conflict (owner_id) do update set country_code = excluded.country_code,
      source = excluded.source, payment_intent_id = excluded.payment_intent_id, verified_at = now()
    where account_billing_countries.source = 'mock' and excluded.source = 'ameria'`;
}
