import { apiFetch } from '@/lib/api-client';
import type {
  AccountRegion,
  RegionChangeNotice,
  SubscriptionPriceQuote,
} from '@/lib/subscription-pricing';

/**
 * Account-level subscription (H1+). Subscriptions are split by product kind:
 * `owner` sells the organization product (queues/analytics, commission rates),
 * `consumer` sells platform value to an ordinary person (forecast windows,
 * reminders, freed-slot claims). One account can hold both.
 */
export type SubscriptionKind = 'owner' | 'consumer';

export type AccountSubscription = {
  owner_id: string;
  kind: SubscriptionKind;
  plan_id: string;
  commission_rate: number | null;
  flat_fee: number | null;
  started_at: string | null;
  expires_at: string | null;
  paid_pricing?: SubscriptionPriceQuote | null;
};

export type SubscriptionPlan = {
  id: string;
  name: string;
  kind: SubscriptionKind;
  price_monthly: number | string;
  /** Canonical plan price; price_monthly is the server's regional amount. */
  base_price_monthly?: number;
  pricing?: SubscriptionPriceQuote;
  commission_rate: number | null;
  flat_fee: number | null;
  description?: string | null;
  feature_list?: string[];
};

export type Entitlements = Record<string, boolean>;

/**
 * Delayed welcome gift: created on the first app entry, activated on the first
 * entry three days later, and active for 50 days. `plan_name` is resolved by
 * the backend so the client never maps raw plan ids.
 */
export type SubscriptionPromotion = {
  owner_id: string;
  kind: SubscriptionKind;
  plan_id: string;
  plan_name: string;
  campaign_id: string | null;
  campaign_label: string | null;
  /** Admin-authored banner copy (optional; `{{plan}}`/`{{count}}` interpolate). */
  custom_title: string | null;
  custom_body: string | null;
  duration_days: number | null;
  grant_at: string;
  granted_at: string | null;
  expires_at: string | null;
  cancelled_at: string | null;
};

export async function getAccountSubscription(
  kind: SubscriptionKind = 'owner',
): Promise<{ subscription: AccountSubscription | null; features: Entitlements }> {
  const res = await apiFetch<{ subscription: AccountSubscription; features: Entitlements }>(
    `/api/account/subscription?kind=${kind}`,
  );
  return { subscription: res.subscription ?? null, features: res.features ?? {} };
}

export async function getAccountPlans(
  kind: SubscriptionKind = 'owner',
  detectedCountry?: string,
): Promise<SubscriptionPlan[]> {
  const { plans } = await apiFetch<{ plans: SubscriptionPlan[] }>(
    `/api/account/plans?kind=${kind}${detectedCountry ? `&detectedCountry=${encodeURIComponent(detectedCountry)}` : ''}`,
  );
  return plans;
}

export async function getAccountRegion(): Promise<{ region: AccountRegion }> {
  return apiFetch('/api/account/region');
}

export async function setAccountRegion(input: {
  countryCode: string;
  city: string | null;
  source: 'gps' | 'manual' | 'ip';
  confirmed: true;
}): Promise<{ region: AccountRegion; notices: RegionChangeNotice[] }> {
  return apiFetch('/api/account/region', {
    method: 'PUT',
    body: input,
  });
}

/** Current welcome-gift state for the account (one row per product kind). */
export async function getSubscriptionPromotions(): Promise<SubscriptionPromotion[]> {
  const { promotions } = await apiFetch<{ promotions: SubscriptionPromotion[] }>(
    '/api/account/promo',
  );
  return promotions ?? [];
}

/** Switch to a free plan (paid plans require a checkout). */
export async function applyAccountSubscription(
  planId: string,
): Promise<AccountSubscription | null> {
  const { subscription } = await apiFetch<{ subscription: AccountSubscription }>(
    '/api/account/subscription',
    { method: 'POST', body: { planId } },
  );
  return subscription;
}
