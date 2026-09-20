import { apiFetch } from '@/lib/api-client';

/**
 * Account-level subscription (H1+). Mirrors the `account_subscriptions` row;
 * typed locally because the table post-dates the last type generation.
 */
export type AccountSubscription = {
  owner_id: string;
  plan_id: string;
  tier: string;
  commission_rate: number | null;
  flat_fee: number | null;
  started_at: string | null;
  expires_at: string | null;
};

export async function getAccountSubscription(): Promise<AccountSubscription | null> {
  const { subscription } = await apiFetch<{ subscription: AccountSubscription }>(
    '/api/account/subscription',
  );
  return subscription;
}

/** Switch to a free plan (paid plans require a checkout). */
export async function applyAccountSubscription(planId: string): Promise<AccountSubscription | null> {
  const { subscription } = await apiFetch<{ subscription: AccountSubscription }>(
    '/api/account/subscription',
    { method: 'POST', body: { planId } },
  );
  return subscription;
}
