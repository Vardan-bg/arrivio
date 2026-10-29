import type { ISql } from 'postgres';

import { sql } from '../db';
import type { SubscriptionKind } from './entitlements';

/**
 * Delayed welcome gift.
 *
 * The clock starts on the first app entry (login / signup / session restore:
 * every path goes through the auth routes). After the campaign's delay, the
 * first entry at or after that moment activates its plan for the configured
 * duration. `subscription_promotions` is the durable marker: the plan is
 * written into `account_subscriptions` exactly once, so a refresh or a second
 * device cannot extend the gift.
 *
 * Campaigns are admin-managed (`/api/admin/promotions`). One campaign can be
 * enabled per product kind. Pending gift rows reference their campaign, so
 * disabling/removing it stops gifts that have not been granted yet; an already
 * granted gift runs to its own expiry.
 *
 * A paid subscription always wins: if the account bought a plan before the
 * gift is due, the promo row is cancelled and never overrides what they pay
 * for. When a granted gift ends, the subscription row falls back to the free
 * plan (entitlements already degrade expired plans, this keeps the displayed
 * current plan honest).
 */
export const DAY_MS = 86400000;

export type SubscriptionPromotion = {
  owner_id: string;
  kind: SubscriptionKind;
  plan_id: string;
  plan_name: string;
  campaign_id: string | null;
  campaign_label: string | null;
  custom_title: string | null;
  custom_body: string | null;
  duration_days: number | null;
  grant_at: string;
  granted_at: string | null;
  expires_at: string | null;
  cancelled_at: string | null;
};

type PlanRow = {
  id: string;
  name: string;
  price_monthly: number | string | null;
  commission_rate: number | string | null;
  flat_fee: number | string | null;
};

type CampaignRow = {
  id: string;
  label: string;
  kind: SubscriptionKind;
  plan_id: string;
  delay_days: number;
  duration_days: number;
  title: string | null;
  body: string | null;
  enabled: boolean;
};

type PromoRow = {
  owner_id: string;
  kind: SubscriptionKind;
  plan_id: string;
  campaign_id: string | null;
  grant_at: string;
  granted_at: string | null;
  expires_at: string | null;
  cancelled_at: string | null;
};

type SubscriptionRow = {
  plan_id: string;
  expires_at: string | null;
};

/** The query surface shared by the pool and the `sql.begin` transaction handle. */
type QueryTx = ISql;

export function freePlanId(kind: SubscriptionKind): string {
  return kind === 'consumer' ? 'consumer_free' : 'free';
}

async function freePlan(tx: QueryTx, kind: SubscriptionKind): Promise<PlanRow | null> {
  const rows = await tx<PlanRow[]>`
    select id, name, price_monthly, commission_rate, flat_fee
    from subscription_plans where id = ${freePlanId(kind)}`;
  return rows[0] ?? null;
}

/** The single enabled campaign for a kind (partial unique index guarantees it). */
async function activeCampaign(
  tx: QueryTx,
  kind: SubscriptionKind,
): Promise<CampaignRow | null> {
  const rows = await tx<CampaignRow[]>`
    select * from subscription_promotion_campaigns
    where kind = ${kind} and enabled
    order by created_at desc
    limit 1`;
  return rows[0] ?? null;
}

async function campaignById(
  tx: QueryTx,
  id: string | null,
): Promise<CampaignRow | null> {
  if (!id) return null;
  const rows = await tx<CampaignRow[]>`
    select * from subscription_promotion_campaigns where id = ${id}`;
  return rows[0] ?? null;
}

function isActivePaid(subscription: SubscriptionRow | undefined, kind: SubscriptionKind): boolean {
  if (!subscription) return false;
  if (subscription.plan_id === freePlanId(kind)) return false;
  return subscription.expires_at == null || new Date(subscription.expires_at) > new Date();
}

function sameInstant(a: string | Date | null, b: string | Date | null): boolean {
  if (a == null || b == null) return a == null && b == null;
  return new Date(a).getTime() === new Date(b).getTime();
}

/**
 * Create the promo marker for a free account, activate it when due, and cancel
 * it if the account already pays or the campaign is gone/disabled. Idempotent;
 * safe to call on every app entry. Returns the account's promo rows (including
 * cancelled ones, so the client can explain what happened).
 */
export async function syncSubscriptionPromotions(
  userId: string,
  isQueueOwner: boolean,
): Promise<SubscriptionPromotion[]> {
  if (!userId) return [];
  // Owners get the organization gift; everyone gets the personal one. An owner
  // therefore holds both rows and sees each product's gift in its own area.
  const kinds: SubscriptionKind[] = isQueueOwner ? ['owner', 'consumer'] : ['consumer'];
  const now = new Date();

  await sql.begin(async (tx) => {
    // Serialize per account: two devices entering together must not both grant.
    await tx`select pg_advisory_xact_lock(hashtextextended(${userId}, 424242))`;

    for (const kind of kinds) {
      const subscriptionRows = await tx<SubscriptionRow[]>`
        select plan_id, expires_at from account_subscriptions
        where owner_id = ${userId} and kind = ${kind}`;
      const subscription = subscriptionRows[0];

      let promoRows = await tx<PromoRow[]>`
        select * from subscription_promotions
        where owner_id = ${userId} and kind = ${kind}
        for update`;
      let promo = promoRows[0];

      if (!promo) {
        // Never start a gift for an account that already pays.
        if (isActivePaid(subscription, kind)) continue;
        const campaign = await activeCampaign(tx, kind);
        if (!campaign) continue;
        const grantAt = new Date(now.getTime() + campaign.delay_days * DAY_MS);
        await tx`
          insert into subscription_promotions
            (owner_id, kind, plan_id, campaign_id, grant_at)
          values
            (${userId}, ${kind}, ${campaign.plan_id}, ${campaign.id}, ${grantAt.toISOString()})
          on conflict (owner_id, kind) do nothing`;
        promoRows = await tx<PromoRow[]>`
          select * from subscription_promotions
          where owner_id = ${userId} and kind = ${kind}
          for update`;
        promo = promoRows[0];
        if (!promo) continue;
      }

      if (promo.cancelled_at) continue;

      if (promo.granted_at) {
        const expired = promo.expires_at != null && new Date(promo.expires_at) <= now;
        if (expired) {
          const free = await freePlan(tx, kind);
          if (free) {
            await tx`
              update account_subscriptions set
                plan_id = ${free.id},
                commission_rate = ${free.commission_rate},
                flat_fee = ${free.flat_fee},
                paid_pricing = null,
                started_at = null,
                expires_at = null
              where owner_id = ${userId} and kind = ${kind}
                and plan_id = ${promo.plan_id}
                and expires_at is not null and expires_at <= ${now.toISOString()}`;
          }
          continue;
        }
        // A paid purchase or a manual downgrade replaced the granted gift;
        // stop advertising it as active.
        const superseded =
          !subscription ||
          subscription.plan_id !== promo.plan_id ||
          !sameInstant(subscription.expires_at, promo.expires_at);
        if (superseded) {
          await tx`
            update subscription_promotions set cancelled_at = ${now.toISOString()}, updated_at = now()
            where owner_id = ${userId} and kind = ${kind}`;
        }
        continue;
      }

      // Pending gifts follow the live campaign: deletion or disabling stops
      // the gift instead of activating a configuration an admin turned off.
      const campaign = await campaignById(tx, promo.campaign_id);
      if (!campaign || !campaign.enabled) {
        await tx`
          update subscription_promotions set cancelled_at = ${now.toISOString()}, updated_at = now()
          where owner_id = ${userId} and kind = ${kind}`;
        continue;
      }

      // A paid plan bought before the gift is due cancels the gift for good.
      if (isActivePaid(subscription, kind)) {
        await tx`
          update subscription_promotions set cancelled_at = ${now.toISOString()}, updated_at = now()
          where owner_id = ${userId} and kind = ${kind}`;
        continue;
      }

      if (now < new Date(promo.grant_at)) continue;

      const planRows = await tx<PlanRow[]>`
        select id, name, price_monthly, commission_rate, flat_fee
        from subscription_plans where id = ${promo.plan_id}`;
      const plan = planRows[0];
      if (!plan) {
        await tx`
          update subscription_promotions set cancelled_at = ${now.toISOString()}, updated_at = now()
          where owner_id = ${userId} and kind = ${kind}`;
        continue;
      }

      const expiresAt = new Date(now.getTime() + campaign.duration_days * DAY_MS);
      // Conditional upsert: a paid plan that wins a concurrent checkout keeps
      // the row. `do update ... where` re-evaluates under READ COMMITTED after
      // taking the row lock, so this is race-safe, not just a read-time check.
      const applied = await tx<{ owner_id: string }[]>`
        insert into account_subscriptions
          (owner_id, kind, plan_id, commission_rate, flat_fee, started_at, expires_at)
        values
          (${userId}, ${kind}, ${plan.id}, ${plan.commission_rate}, ${plan.flat_fee},
           ${now.toISOString()}, ${expiresAt.toISOString()})
        on conflict (owner_id, kind) do update set
          plan_id = excluded.plan_id,
          commission_rate = excluded.commission_rate,
          flat_fee = excluded.flat_fee,
          started_at = excluded.started_at,
          expires_at = excluded.expires_at,
          paid_pricing = null
        where account_subscriptions.plan_id = ${freePlanId(kind)}
           or account_subscriptions.expires_at <= ${now.toISOString()}
        returning owner_id`;
      if (!applied[0]) {
        await tx`
          update subscription_promotions set cancelled_at = ${now.toISOString()}, updated_at = now()
          where owner_id = ${userId} and kind = ${kind}`;
        continue;
      }
      await tx`
        update subscription_promotions set
          granted_at = ${now.toISOString()},
          expires_at = ${expiresAt.toISOString()},
          updated_at = now()
        where owner_id = ${userId} and kind = ${kind}`;
    }
  });

  const rows = await sql<(PromoRow & {
    plan_name: string;
    campaign_label: string | null;
    custom_title: string | null;
    custom_body: string | null;
    duration_days: number | null;
  })[]>`
    select p.*,
      coalesce(plan.name, p.plan_id) as plan_name,
      c.label as campaign_label,
      c.title as custom_title,
      c.body as custom_body,
      c.duration_days
    from subscription_promotions p
    left join subscription_plans plan on plan.id = p.plan_id
    left join subscription_promotion_campaigns c on c.id = p.campaign_id
    where p.owner_id = ${userId}
    order by p.kind`;
  return rows;
}
