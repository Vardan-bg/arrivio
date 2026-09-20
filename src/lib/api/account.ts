import { apiFetch } from '@/lib/api-client';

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
  tier: string;
  commission_rate: number | null;
  flat_fee: number | null;
  started_at: string | null;
  expires_at: string | null;
};

export type SubscriptionPlan = {
  id: string;
  name: string;
  kind: SubscriptionKind;
  price_monthly: number | string;
  commission_rate: number | null;
  flat_fee: number | null;
  description?: string | null;
  feature_list?: string[];
};

export type Entitlements = Record<string, boolean>;

export async function getAccountSubscription(
  kind: SubscriptionKind = 'owner',
): Promise<{ subscription: AccountSubscription | null; features: Entitlements }> {
  const res = await apiFetch<{ subscription: AccountSubscription; features: Entitlements }>(
    `/api/account/subscription?kind=${kind}`,
  );
  return { subscription: res.subscription ?? null, features: res.features ?? {} };
}

export async function getAccountPlans(kind: SubscriptionKind = 'owner'): Promise<SubscriptionPlan[]> {
  const { plans } = await apiFetch<{ plans: SubscriptionPlan[] }>(`/api/account/plans?kind=${kind}`);
  return plans;
}

/** Switch to a free plan (paid plans require a checkout). */
export async function applyAccountSubscription(planId: string): Promise<AccountSubscription | null> {
  const { subscription } = await apiFetch<{ subscription: AccountSubscription }>(
    '/api/account/subscription',
    { method: 'POST', body: { planId } },
  );
  return subscription;
}
