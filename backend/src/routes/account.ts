import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';

import { sql } from '../db';
import { config } from '../config';
import { initPayment } from '../lib/ameria';
import { getEntitlements, type SubscriptionKind } from '../lib/entitlements';
import { syncSubscriptionPromotions } from '../lib/subscription-promo';

type PlanRow = {
  id: string;
  name: string;
  kind: string;
  price_monthly: number | null;
  commission_rate: number | null;
  flat_fee: number | null;
  /** Human-readable feature list (the UI shows it as the plan's checklist). */
  feature_list: string[] | null;
};

type SubscriptionRow = {
  owner_id: string;
  kind: string;
  plan_id: string;
  commission_rate: number | null;
  flat_fee: number | null;
  started_at: string | null;
  expires_at: string | null;
};

const KINDS: SubscriptionKind[] = ['owner', 'consumer'];

/**
 * How long a checkout may sit unresolved before it stops blocking a new one.
 * An abandoned hosted pay page never sends a callback, so without an expiry its
 * `pending` row would lock the account out of that plan forever (409
 * checkout_in_progress).
 */
const CHECKOUT_TTL_MINUTES = 30;

function parseKind(value: unknown): SubscriptionKind {
  return value === 'consumer' ? 'consumer' : 'owner';
}

function freeSubscription(ownerId: string, kind: SubscriptionKind): SubscriptionRow {
  return {
    owner_id: ownerId,
    kind,
    plan_id: kind === 'consumer' ? 'consumer_free' : 'free',
    commission_rate: null,
    flat_fee: null,
    started_at: null,
    expires_at: null,
  };
}

/**
 * Account subscriptions are split by product kind (H1+): `owner` sells the
 * organization product (queues/analytics, carries commission rates), `consumer`
 * sells platform value to an ordinary person (forecast windows, reminders,
 * freed-slot claims). One account can hold both, so every route here is
 * explicit about which one it touches — the default stays `owner` so existing
 * clients keep working.
 */
export async function accountRoutes(app: FastifyInstance) {
  /** List the plans of one kind (drives the plan cards + paywall CTA). */
  app.get<{ Querystring: { kind?: string } }>(
    '/api/account/plans',
    { preHandler: app.requireAuth },
    async (request) => {
      const kind = parseKind(request.query.kind);
      const plans = await sql<PlanRow[]>`
        select id, name, kind, price_monthly, commission_rate, flat_fee, feature_list
        from subscription_plans where kind = ${kind} order by sort_order`;
      return { plans };
    },
  );

  /**
   * The delayed welcome gift for this account. Also a sync point: opening the
   * app on the due day activates the gift even if the client never called
   * `/api/auth/me` this session.
   */
  app.get('/api/account/promo', { preHandler: app.requireAuth }, async (request) => {
    const profiles = await sql<{ is_queue_owner: boolean }[]>`
      select is_queue_owner from profiles where id = ${request.userId}`;
    const promotions = await syncSubscriptionPromotions(
      request.userId,
      profiles[0]?.is_queue_owner ?? false,
    );
    return { promotions };
  });

  app.get<{ Querystring: { kind?: string } }>(
    '/api/account/subscription',
    { preHandler: app.requireAuth },
    async (request) => {
      const kind = parseKind(request.query.kind);
      const rows = await sql<SubscriptionRow[]>`
        select * from account_subscriptions where owner_id = ${request.userId} and kind = ${kind}`;
      if (rows[0]) return { subscription: rows[0], features: (await getEntitlements(request.userId, kind)).features };
      const planId = kind === 'consumer' ? 'consumer_free' : 'free';
      const created = await sql<SubscriptionRow[]>`
        insert into account_subscriptions (owner_id, kind, plan_id)
        values (${request.userId}, ${kind}, ${planId})
        on conflict (owner_id, kind) do update set updated_at = now()
        returning *`;
      const subscription = created[0] ?? freeSubscription(request.userId, kind);
      return { subscription, features: (await getEntitlements(request.userId, kind)).features };
    },
  );

  /** Switch to a free plan of a kind (paid plans must go through a checkout). */
  app.post<{ Body: { planId?: string } }>(
    '/api/account/subscription',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const planId = request.body?.planId;
      if (!planId) return reply.code(400).send({ error: 'plan_required' });
      const plans = await sql<PlanRow[]>`
        select id, name, kind, price_monthly, commission_rate, flat_fee
        from subscription_plans where id = ${planId}`;
      const plan = plans[0];
      if (!plan) return reply.code(400).send({ error: 'invalid_plan' });
      if (!KINDS.includes(plan.kind as SubscriptionKind)) {
        return reply.code(400).send({ error: 'invalid_plan_kind' });
      }
      if (Number(plan.price_monthly ?? 0) > 0) {
        return reply.code(400).send({ error: 'payment_required' });
      }
      const updated = await sql<SubscriptionRow[]>`
        update account_subscriptions set
          plan_id = ${planId},
          commission_rate = ${plan.commission_rate},
          flat_fee = ${plan.flat_fee},
          started_at = now(),
          expires_at = null
        where owner_id = ${request.userId} and kind = ${plan.kind}
        returning *`;
      if (!updated[0]) return reply.code(404).send({ error: 'subscription_not_found' });
      return { subscription: updated[0] };
    },
  );

  /** Start a paid subscription checkout (hosted pay page). */
  app.post<{ Body: { planId?: string; platform?: 'web' | 'native' } }>(
    '/api/account/subscription/initiate',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const planId = request.body?.planId;
      const platform = request.body?.platform ?? 'web';
      if (!planId) return reply.code(400).send({ error: 'plan_required' });
      const plans = await sql<PlanRow[]>`
        select id, name, kind, price_monthly, commission_rate, flat_fee
        from subscription_plans where id = ${planId}`;
      const plan = plans[0];
      if (!plan) return reply.code(400).send({ error: 'invalid_plan' });
      if (!KINDS.includes(plan.kind as SubscriptionKind)) {
        return reply.code(400).send({ error: 'invalid_plan_kind' });
      }
      const amount = Number(plan.price_monthly ?? 0);
      if (amount <= 0) return reply.code(400).send({ error: 'plan_is_free' });

      // Expire abandoned checkouts first: only a checkout still inside its
      // window counts as in-progress, so a dropped redirect never dead-locks
      // the plan. `processing` is included so a crashed callback can't stick.
      const cutoff = new Date(Date.now() - CHECKOUT_TTL_MINUTES * 60000);
      await sql`
        update payment_intents set status = 'failed', error = 'Checkout expired', updated_at = now()
        where user_id = ${request.userId} and plan_id = ${planId} and queue_id is null
          and status in ('pending', 'processing') and created_at < ${cutoff}`;
      const pending = await sql`
        select id from payment_intents
        where user_id = ${request.userId} and plan_id = ${planId} and queue_id is null
          and status in ('pending', 'processing')
        order by created_at desc limit 1`;
      if (pending[0]) return reply.code(409).send({ error: 'checkout_in_progress' });

      const orderIdRows = await sql`select nextval('ameria_order_id_seq')::bigint as v`;
      const orderId = Number(orderIdRows[0].v);
      const intent = (await sql`
        insert into payment_intents
          (user_id, plan_id, subscription_kind, platform, amount, currency, order_id, status)
        values
          (${request.userId}, ${planId}, ${plan.kind},
           ${platform === 'native' ? 'native' : 'web'}, ${amount}, 'USD', ${orderId}, 'pending')
        returning id`)[0] as { id: string };
      const init = await initPayment({
        amount,
        currency: 'USD',
        orderId,
        description: 'attnd.io subscription',
        backUrl: `${config.publicApiUrl}/api/payments/ameria/callback`,
        opaque: intent.id,
      });
      if (!init.ok) {
        await sql`update payment_intents set status = 'failed', error = ${init.error} where id = ${intent.id}`;
        return reply.code(502).send({ error: init.error });
      }
      await sql`update payment_intents set payment_id = ${init.paymentId} where id = ${intent.id}`;
      return { orderId, redirectUrl: init.redirectUrl };
    },
  );

  /** Dev-only mock subscription (PAYMENT_PROVIDER=mock), no bank call. */
  app.post<{ Body: { planId?: string } }>(
    '/api/account/subscription/mock-pay',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (config.paymentProvider !== 'mock') {
        return reply.code(404).send({ error: 'Not found' });
      }
      const planId = request.body?.planId;
      if (!planId) return reply.code(400).send({ error: 'plan_required' });
      const plans = await sql<PlanRow[]>`
        select id, name, kind, price_monthly, commission_rate, flat_fee
        from subscription_plans where id = ${planId}`;
      const plan = plans[0];
      if (!plan) return reply.code(400).send({ error: 'invalid_plan' });
      if (!KINDS.includes(plan.kind as SubscriptionKind)) {
        return reply.code(400).send({ error: 'invalid_plan_kind' });
      }
      const amount = Number(plan.price_monthly ?? 0);
      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86400000);
      const updated = await sql.begin(async (tx) => {
        const rows = await tx<SubscriptionRow[]>`
          update account_subscriptions set
            plan_id = ${planId},
            commission_rate = ${plan.commission_rate},
            flat_fee = ${plan.flat_fee},
            started_at = ${now.toISOString()},
            expires_at = ${end.toISOString()}
          where owner_id = ${request.userId} and kind = ${plan.kind}
          returning *`;
        await tx`
          insert into payment_intents
            (user_id, plan_id, subscription_kind, platform, amount, currency, order_id, payment_id, status)
          values
            (${request.userId}, ${planId}, ${plan.kind}, 'web', ${amount}, 'USD',
             ${crypto.randomInt(1000000, 9999999)}, 'mock_' || gen_random_uuid()::text, 'completed')`;
        return rows[0];
      });
      return { success: true, subscription: updated };
    },
  );
}
