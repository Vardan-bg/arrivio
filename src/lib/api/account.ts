import { apiFetch } from '@/lib/api-client';
import type { AuthProfile } from '@/lib/api/auth';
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

export type AppliedDiscount = {
  code: string;
  label: string | null;
  kind: 'percent' | 'amount';
  value: number;
};

export type PlanQuoteResult = {
  plans: SubscriptionPlan[];
  discount: AppliedDiscount | null;
  discountError: string | null;
};

export type Entitlements = Record<string, boolean>;

/**
 * Backend payment posture. `disabled` is the free-only launch: plans stay
 * visible, but paid checkout must not start and the UI explains "coming soon".
 */
export type PaymentsAvailability = {
  available: boolean;
  provider: 'ameria' | 'mock' | 'disabled';
};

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

export async function getAccountSubscription(kind: SubscriptionKind = 'owner'): Promise<{
  subscription: AccountSubscription | null;
  features: Entitlements;
  /** Optional for older backends/callers; absent means payments are available. */
  payments?: PaymentsAvailability;
}> {
  const res = await apiFetch<{
    subscription: AccountSubscription;
    features: Entitlements;
    payments?: PaymentsAvailability;
  }>(`/api/account/subscription?kind=${kind}`);
  return {
    subscription: res.subscription ?? null,
    features: res.features ?? {},
    payments: res.payments,
  };
}

/**
 * Turn the current account into a business account (idempotent). The backend
 * only flips `is_queue_owner`; the draft organization is created by a trigger.
 * The same account keeps its customer role — no second account or re-login.
 */
export async function becomeOwner(): Promise<AuthProfile> {
  const { profile } = await apiFetch<{ profile: AuthProfile }>('/api/account/become-owner', {
    method: 'POST',
  });
  return profile;
}

/**
 * Remember the signed-in account's UI language (`profiles.locale`): it fills in
 * the locale on a new device and drives localized email. Called only for an
 * explicit user choice, never for automatic device detection.
 */
export async function updateAccountLocale(locale: string): Promise<void> {
  await apiFetch('/api/account/locale', { method: 'PATCH', body: { locale } });
}

/**
 * Plans with the automatic discount policy already applied. Customers never
 * enter a code; the backend picks the best matching enabled policy.
 */
export async function getAccountPlansWithDiscount(
  kind: SubscriptionKind = 'owner',
  detectedCountry?: string,
): Promise<PlanQuoteResult> {
  const params = new URLSearchParams({ kind });
  if (detectedCountry) params.set('detectedCountry', detectedCountry);
  const result = await apiFetch<{
    plans: SubscriptionPlan[];
    discount?: AppliedDiscount | null;
    discountError?: string | null;
  }>(`/api/account/plans?${params.toString()}`);
  return {
    plans: result.plans,
    discount: result.discount ?? null,
    discountError: result.discountError ?? null,
  };
}

export async function getAccountPlans(
  kind: SubscriptionKind = 'owner',
  detectedCountry?: string,
): Promise<SubscriptionPlan[]> {
  return (await getAccountPlansWithDiscount(kind, detectedCountry)).plans;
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
