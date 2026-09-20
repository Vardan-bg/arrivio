import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';

import { sql } from '../db';
import { config } from '../config';
import { initPayment } from '../lib/ameria';

type PlanRow = {
  id: string;
  price_monthly: number | null;
  commission_rate: number | null;
  flat_fee: number | null;
};

type SubscriptionRow = {
  owner_id: string;
  plan_id: string;
  tier: string;
  commission_rate: number | null;
  flat_fee: number | null;
  started_at: string | null;
  expires_at: string | null;
};

function freeSubscription(ownerId: string): SubscriptionRow {
  return {
    owner_id: ownerId,
    plan_id: 'free',
    tier: 'free',
    commission_rate: null,
    flat_fee: null,
    started_at: null,
    expires_at: null,
  };
}

/** H1/H2: subscription is account-scoped, shared by every queue the account owns. */
export async function accountRoutes(app: FastifyInstance) {
  app.get('/api/account/subscription', { preHandler: app.requireAuth }, async (request) => {
    const rows = await sql<SubscriptionRow[]>`
      select * from account_subscriptions where owner_id = ${request.userId}`;
    if (rows[0]) return { subscription: rows[0] };
    const created = await sql<SubscriptionRow[]>`
      insert into account_subscriptions (owner_id, plan_id, tier)
      values (${request.userId}, 'free', 'free')
      on conflict (owner_id) do update set updated_at = now()
      returning *`;
    return { subscription: created[0] ?? freeSubscription(request.userId) };
  });

  /** Switch to a free plan (paid plans must go through a checkout). */
  app.post<{ Body: { planId?: string } }>(
    '/api/account/subscription',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const planId = request.body?.planId;
      if (!planId) return reply.code(400).send({ error: 'plan_required' });
      const plans = await sql<PlanRow[]>`
        select id, price_monthly, commission_rate, flat_fee from subscription_plans where id = ${planId}`;
      const plan = plans[0];
      if (!plan) return reply.code(400).send({ error: 'invalid_plan' });
      if (Number(plan.price_monthly ?? 0) > 0) {
        return reply.code(400).send({ error: 'payment_required' });
      }
      const updated = await sql<SubscriptionRow[]>`
        update account_subscriptions set
          plan_id = ${planId},
          tier = ${planId},
          commission_rate = ${plan.commission_rate},
          flat_fee = ${plan.flat_fee},
          started_at = now(),
          expires_at = null
        where owner_id = ${request.userId}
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
        select id, price_monthly, commission_rate, flat_fee from subscription_plans where id = ${planId}`;
      const plan = plans[0];
      if (!plan) return reply.code(400).send({ error: 'invalid_plan' });
      const amount = Number(plan.price_monthly ?? 0);
      if (amount <= 0) return reply.code(400).send({ error: 'plan_is_free' });

      const pending = await sql`
        select id from payment_intents
        where user_id = ${request.userId} and plan_id = ${planId} and queue_id is null
          and status in ('pending', 'processing')
        order by created_at desc limit 1`;
      if (pending[0]) return reply.code(409).send({ error: 'checkout_in_progress' });

      const orderIdRows = await sql`select nextval('ameria_order_id_seq')::bigint as v`;
      const orderId = Number(orderIdRows[0].v);
      const intent = (await sql`
        insert into payment_intents (user_id, plan_id, platform, amount, currency, order_id, status)
        values (${request.userId}, ${planId}, ${platform === 'native' ? 'native' : 'web'}, ${amount}, 'USD', ${orderId}, 'pending')
        returning id`)[0] as { id: string };
      const init = await initPayment({
        amount,
        currency: 'USD',
        orderId,
        description: 'Arrivio subscription',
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
        select id, price_monthly, commission_rate, flat_fee from subscription_plans where id = ${planId}`;
      const plan = plans[0];
      if (!plan) return reply.code(400).send({ error: 'invalid_plan' });
      const amount = Number(plan.price_monthly ?? 0);
      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86400000);
      const updated = await sql.begin(async (tx) => {
        const rows = await tx<SubscriptionRow[]>`
          update account_subscriptions set
            plan_id = ${planId},
            tier = ${planId},
            commission_rate = ${plan.commission_rate},
            flat_fee = ${plan.flat_fee},
            started_at = ${now.toISOString()},
            expires_at = ${end.toISOString()}
          where owner_id = ${request.userId}
          returning *`;
        await tx`
          insert into payment_intents
            (user_id, plan_id, platform, amount, currency, order_id, payment_id, status)
          values
            (${request.userId}, ${planId}, 'web', ${amount}, 'USD',
             ${crypto.randomInt(1000000, 9999999)}, 'mock_' || gen_random_uuid()::text, 'completed')`;
        return rows[0];
      });
      return { success: true, subscription: updated };
    },
  );
}
