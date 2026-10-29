import type { ISql } from 'postgres';

import { sql } from '../db';
import {
  quoteSubscriptionPrice,
  type AccountRegion,
  type RegionChangeNotice,
} from '../shared/subscription-pricing';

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

/** A country change never mutates an active subscription or charges the user. */
export async function regionChangeNotices(
  tx: ISql,
  userId: string,
  countryCode: string,
): Promise<RegionChangeNotice[]> {
  const rows = await tx<
    {
      kind: 'owner' | 'consumer';
      name: string;
      expires_at: string;
      price_monthly: string;
    }[]
  >`
    select s.kind, p.name, s.expires_at, p.price_monthly
    from account_subscriptions s join subscription_plans p on p.id = s.plan_id
    where s.owner_id = ${userId} and s.expires_at > now() and p.price_monthly > 0
    order by s.kind`;
  return rows.map((row) => ({
    kind: row.kind,
    planName: row.name,
    accessUntil: row.expires_at,
    nextPrice: quoteSubscriptionPrice(row.price_monthly, countryCode).amount,
    currency: 'USD',
  }));
}
