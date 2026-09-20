import { sql } from '../db';

export type SubscriptionKind = 'owner' | 'consumer';

export type Entitlements = {
  kind: SubscriptionKind;
  planId: string;
  tier: string;
  features: Record<string, boolean>;
  expiresAt: string | null;
};

const FREE_FEATURES: Record<SubscriptionKind, Record<string, boolean>> = {
  // Every queue backed by an account gets the basic forecast block for its customers.
  owner: { forecast_basic: true },
  consumer: { forecast_basic: true },
};

/**
 * Resolve what an account is entitled to for one product kind. Reads the
 * subscription row for (user, kind) and merges the plan's boolean feature
 * flags. An expired paid plan degrades to the kind's free defaults.
 *
 * Missing rows (e.g. an account created before the migration) are treated as
 * the free tier; routes never 500 because a subscription row is absent.
 */
export async function getEntitlements(
  userId: string,
  kind: SubscriptionKind,
): Promise<Entitlements> {
  if (!userId) {
    return { kind, planId: `${kind}_free`, tier: 'free', features: FREE_FEATURES[kind], expiresAt: null };
  }
  const rows = await sql<{
    plan_id: string;
    tier: string;
    features: Record<string, boolean> | null;
    expires_at: string | null;
  }[]>`
    select s.plan_id, s.tier, p.features, s.expires_at
    from account_subscriptions s
    left join subscription_plans p on p.id = s.plan_id
    where s.owner_id = ${userId} and s.kind = ${kind}`;
  const row = rows[0];
  if (!row) {
    return { kind, planId: `${kind}_free`, tier: 'free', features: FREE_FEATURES[kind], expiresAt: null };
  }
  const expired = row.expires_at != null && new Date(row.expires_at) < new Date();
  if (expired) {
    return { kind, planId: `${kind}_free`, tier: 'free', features: FREE_FEATURES[kind], expiresAt: row.expires_at };
  }
  return {
    kind,
    planId: row.plan_id,
    tier: row.tier,
    features: { ...FREE_FEATURES[kind], ...(row.features ?? {}) },
    expiresAt: row.expires_at,
  };
}

export async function hasFeature(
  userId: string,
  kind: SubscriptionKind,
  feature: string,
): Promise<boolean> {
  const ent = await getEntitlements(userId, kind);
  return ent.features[feature] === true;
}
