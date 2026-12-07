import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';

import { sql } from '../db';
import { config } from '../config';
import { initPayment } from '../lib/ameria';
import { currentPaymentMode, paymentsAvailable } from '../lib/payment-availability';
import { getEntitlements, type SubscriptionKind } from '../lib/entitlements';
import { getProfile } from '../lib/auth-session';
import { syncSubscriptionPromotions } from '../lib/subscription-promo';
import {
  CHECKOUT_TTL_MINUTES,
  getAccountRegion,
  getSubscriptionPricingCountry,
  recordBillingCountry,
  lockSubscriptionAccount,
} from '../lib/subscription-pricing';
import {
  completeDiscountRedemption,
  loadDiscountPolicies,
  loadSubscriptionPricingConfig,
  releaseDiscountRedemption,
  reserveDiscount,
} from '../lib/subscription-price-config';
import {
  matchesSubscriptionQuote,
  normalizeBillingCountry,
  quoteSubscriptionPriceWithConfig,
  selectSubscriptionDiscount,
  type SubscriptionDiscount,
  type SubscriptionPriceQuote,
} from '../shared/subscription-pricing';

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
  paid_pricing: SubscriptionPriceQuote | null;
};

const KINDS: SubscriptionKind[] = ['owner', 'consumer'];

/**
 * How long a checkout may sit unresolved before it stops blocking a new one.
 * An abandoned hosted pay page never sends a callback, so without an expiry its
 * `pending` row would lock the account out of that plan forever (409
 * checkout_in_progress).
 */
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
    paid_pricing: null,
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
  app.get<{
    Querystring: { kind?: string; detectedCountry?: string };
  }>('/api/account/plans', { preHandler: app.requireAuth }, async (request) => {
    const kind = parseKind(request.query.kind);
    const plans = await sql<PlanRow[]>`
      select id, name, kind, price_monthly, commission_rate, flat_fee, feature_list
      from subscription_plans where kind = ${kind} order by sort_order`;
    const country = await getSubscriptionPricingCountry(
      request.userId,
      sql,
      request.query.detectedCountry,
    );
    const config = await loadSubscriptionPricingConfig(sql);
    const policies = await loadDiscountPolicies(sql);

    // Discounts are automatic policies: the best matching one is applied to
    // each plan's quote, so the customer never enters a code.
    let appliedDiscount: SubscriptionDiscount | null = null;
    const quoted = [];
    for (const plan of plans) {
      const base = quoteSubscriptionPriceWithConfig({
        planId: plan.id,
        basePrice: plan.price_monthly,
        country,
        config,
      });
      const discount = selectSubscriptionDiscount(
        policies,
        { planId: plan.id, kind, country },
        base.listAmount,
        { discountsEnabled: config.discountsEnabled },
      );
      const pricing = discount
        ? quoteSubscriptionPriceWithConfig({
            planId: plan.id,
            basePrice: plan.price_monthly,
            country,
            config,
            discount,
          })
        : base;
      if (discount && !appliedDiscount) appliedDiscount = discount;
      quoted.push({
        ...plan,
        base_price_monthly: pricing.baseAmount,
        price_monthly: pricing.amount,
        pricing,
      });
    }
    return {
      plans: quoted,
      discount: appliedDiscount
        ? {
            code: appliedDiscount.code,
            label: appliedDiscount.label,
            kind: appliedDiscount.kind,
            value: appliedDiscount.value,
          }
        : null,
      // Kept for older clients; policies are applied automatically now.
      discountError: null,
    };
  });

  app.get('/api/account/region', { preHandler: app.requireAuth }, async (request) => ({
    region: await getAccountRegion(request.userId),
  }));

  /**
   * Remember the account's explicit UI language. It fills in the locale on a
   * new device and localizes transactional email; device auto-detection never
   * calls this, so an untouched account keeps following its phone/browser.
   */
  app.patch<{ Body: { locale?: unknown } }>(
    '/api/account/locale',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const locale = typeof request.body?.locale === 'string' ? request.body.locale.trim() : '';
      if (!locale || locale.length > 20) {
        return reply.code(400).send({ error: 'invalid_locale' });
      }
      const [language] = await sql<{ code: string }[]>`
        select code from languages where code = ${locale}`;
      if (!language) return reply.code(400).send({ error: 'unknown_locale' });
      await sql`
        update profiles set locale = ${language.code}, updated_at = now()
        where id = ${request.userId}`;
      return { locale: language.code };
    },
  );

  /**
   * Turn the signed-in account into a business account. One account can hold
   * the customer and owner roles; this only flips `is_queue_owner`, and the
   * `handle_new_queue_owner` trigger creates the draft organization. Idempotent,
   * and it can never grant admin/reviewer. No re-login or second account.
   */
  app.post(
    '/api/account/become-owner',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const [before] = await sql<{ is_queue_owner: boolean }[]>`
        select is_queue_owner from profiles where id = ${request.userId}`;
      if (!before) return reply.code(404).send({ error: 'profile_not_found' });
      if (!before.is_queue_owner) {
        await sql`
          update profiles set is_queue_owner = true, updated_at = now()
          where id = ${request.userId}`;
      }
      const profile = await getProfile(request.userId);
      if (!profile) return reply.code(404).send({ error: 'profile_not_found' });
      return { profile };
    },
  );

  app.put<{
    Body: { countryCode?: unknown; city?: unknown; source?: unknown; confirmed?: unknown };
  }>('/api/account/region', { preHandler: app.requireAuth }, async (request, reply) => {
    if (request.body?.confirmed !== true)
      return reply.code(400).send({ error: 'region_confirmation_required' });
    const countryCode = normalizeBillingCountry(request.body?.countryCode);
    const source = request.body?.source;
    const city = typeof request.body?.city === 'string' ? request.body.city.trim() || null : null;
    if (
      !countryCode ||
      typeof source !== 'string' ||
      !['manual', 'gps', 'ip'].includes(source) ||
      (city && city.length > 120)
    ) {
      return reply.code(400).send({ error: 'invalid_region' });
    }
    const result = await sql.begin(async (tx) => {
      await lockSubscriptionAccount(tx, request.userId);
      await tx`
          insert into account_regions (owner_id, country_code, city, source)
          values (${request.userId}, ${countryCode}, ${city}, ${source})
          on conflict (owner_id) do update set country_code = excluded.country_code,
            city = excluded.city, source = excluded.source, updated_at = now()`;
      // Keep the response shape for older clients; bank-confirmed pricing and paid periods stay unchanged.
      return { region: { countryCode, city, source }, notices: [] };
    });
    return result;
  });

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
      // The client uses this to show "coming soon" instead of a dead CTA when
      // the deployment is free-only (`PAYMENT_PROVIDER=disabled`).
      const payments = { available: paymentsAvailable(), provider: currentPaymentMode() };
      const rows = await sql<SubscriptionRow[]>`
        select * from account_subscriptions where owner_id = ${request.userId} and kind = ${kind}`;
      if (rows[0])
        return {
          subscription: rows[0],
          features: (await getEntitlements(request.userId, kind)).features,
          payments,
        };
      const planId = kind === 'consumer' ? 'consumer_free' : 'free';
      const created = await sql<SubscriptionRow[]>`
        insert into account_subscriptions (owner_id, kind, plan_id)
        values (${request.userId}, ${kind}, ${planId})
        on conflict (owner_id, kind) do update set updated_at = now()
        returning *`;
      const subscription = created[0] ?? freeSubscription(request.userId, kind);
      return {
        subscription,
        features: (await getEntitlements(request.userId, kind)).features,
        payments,
      };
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
          expires_at = null,
          paid_pricing = null
        where owner_id = ${request.userId} and kind = ${plan.kind}
        returning *`;
      if (!updated[0]) return reply.code(404).send({ error: 'subscription_not_found' });
      return { subscription: updated[0] };
    },
  );

  /** Start a paid subscription checkout (hosted pay page). */
  app.post<{
    Body: {
      planId?: string;
      platform?: 'web' | 'native';
      quote?: unknown;
      holdConsent?: { amount?: unknown; currency?: unknown };
    };
  }>(
    '/api/account/subscription/initiate',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const planId = request.body?.planId;
      const platform = request.body?.platform ?? 'web';
      // Free-only launch: no checkout may start, including a hand-made request
      // or a stale client that still renders the paid CTA.
      if (currentPaymentMode() === 'disabled')
        return reply.code(403).send({ error: 'payments_unavailable' });
      if (config.ameria.testOverride)
        return reply.code(409).send({ error: 'two_step_sandbox_override' });
      if (!planId) return reply.code(400).send({ error: 'plan_required' });
      const plans = await sql<PlanRow[]>`
        select id, name, kind, price_monthly, commission_rate, flat_fee
        from subscription_plans where id = ${planId}`;
      const plan = plans[0];
      if (!plan) return reply.code(400).send({ error: 'invalid_plan' });
      if (!KINDS.includes(plan.kind as SubscriptionKind)) {
        return reply.code(400).send({ error: 'invalid_plan_kind' });
      }
      if (Number(plan.price_monthly ?? 0) <= 0)
        return reply.code(400).send({ error: 'plan_is_free' });

      // Expire abandoned checkouts first: only a checkout still inside its
      // window counts as in-progress, so a dropped redirect never dead-locks
      // the plan. `processing` is included so a crashed callback can't stick.
      const checkout = await sql
        .begin(async (tx) => {
          await lockSubscriptionAccount(tx, request.userId);
          const region = await getAccountRegion(request.userId, tx);
          if (!region.countryCode) return { error: 'region_required' };
          const country = await getSubscriptionPricingCountry(request.userId, tx);
          const [active] = await tx`select plan_id from account_subscriptions
            where owner_id = ${request.userId} and kind = ${plan.kind}
              and plan_id = ${planId} and expires_at > now()`;
          if (active) return { error: 'subscription_still_active' };
          const config = await loadSubscriptionPricingConfig(tx);
          const policies = await loadDiscountPolicies(tx);
          const base = quoteSubscriptionPriceWithConfig({
            planId,
            basePrice: plan.price_monthly,
            country,
            config,
          });
          const eligibleDiscount = selectSubscriptionDiscount(
            policies,
            { planId, kind: plan.kind as 'owner' | 'consumer', country },
            base.listAmount,
            { discountsEnabled: config.discountsEnabled },
          );
          const pricing = eligibleDiscount
            ? quoteSubscriptionPriceWithConfig({
                planId,
                basePrice: plan.price_monthly,
                country,
                config,
                discount: eligibleDiscount,
              })
            : base;
          if (!matchesSubscriptionQuote(request.body?.quote, pricing)) {
            return { error: 'subscription_price_changed' };
          }
          if (
            request.body?.holdConsent?.amount !== pricing.holdAmount ||
            request.body?.holdConsent?.currency !== pricing.currency
          )
            return { error: 'hold_consent_required' };
          const cutoff = new Date(Date.now() - CHECKOUT_TTL_MINUTES * 60000);
          const expired = await tx<{ id: string }[]>`
          update payment_intents set status = 'failed', error = 'Checkout expired', updated_at = now()
          where user_id = ${request.userId} and plan_id = ${planId} and queue_id is null
            and payment_flow = 'single' and status in ('pending', 'processing')
            and created_at < ${cutoff}
          returning id`;
          const pending = await tx`
          select id from payment_intents
          where user_id = ${request.userId} and plan_id = ${planId} and queue_id is null
            and status in ('pending', 'processing', 'authorized')
          order by created_at desc limit 1`;
          if (pending[0]) return { error: 'checkout_in_progress' };

          const orderIdRows = await tx`select nextval('ameria_order_id_seq')::bigint as v`;
          const orderId = Number(orderIdRows[0].v);
          const intent = (
            await tx`
          insert into payment_intents
            (user_id, plan_id, subscription_kind, platform, amount, currency, order_id, status,
             pricing_base_amount, pricing_coefficient, billing_country_code, pricing_version,
             pricing_list_amount, pricing_source, discount_id, discount_code, discount_amount,
             payment_flow, authorized_amount, location_country_code, expires_at)
          values
            (${request.userId}, ${planId}, ${plan.kind},
             ${platform === 'native' ? 'native' : 'web'}, ${pricing.amount}, ${pricing.currency}, ${orderId}, 'pending',
             ${pricing.baseAmount}, ${pricing.coefficient}, ${pricing.countryCode}, ${pricing.version},
             ${pricing.listAmount}, ${pricing.priceSource},
             ${eligibleDiscount?.id ?? null}, ${pricing.discountCode},
             ${pricing.discountCode ? pricing.discountAmount : null},
             'two_step', ${pricing.holdAmount}, ${region.countryCode}, ${new Date(Date.now() + CHECKOUT_TTL_MINUTES * 60000)})
          returning id`
          )[0] as { id: string };
          if (eligibleDiscount) {
            // Throws (and rolls the transaction back) if another checkout took
            // the last global use between the quote and this lock.
            await reserveDiscount(tx, {
              discount: eligibleDiscount,
              userId: request.userId,
              intentId: intent.id,
              amount: pricing.discountAmount,
            });
          }
          for (const row of expired) await releaseDiscountRedemption(tx, row.id);
          return { intent, orderId, pricing };
        })
        .catch((error: unknown) => {
          if ((error as Error).message === 'discount_limit_reached') {
            return { error: 'discount_limit_reached' as const };
          }
          throw error;
        });
      if ('error' in checkout) {
        const code = checkout.error ?? 'checkout_failed';
        const status = code.startsWith('discount_') ? 400 : 409;
        return reply.code(status).send({ error: code });
      }
      const { intent, orderId, pricing } = checkout;
      const init = await initPayment({
        amount: pricing.holdAmount,
        currency: 'USD',
        orderId,
        description: 'attnd.io subscription',
        backUrl: `${config.publicApiUrl}/api/payments/ameria/callback`,
        opaque: intent.id,
      });
      if (!init.ok) {
        await sql.begin(async (tx) => {
          await tx`update payment_intents set status = 'failed', error = ${init.error} where id = ${intent.id}`;
          await releaseDiscountRedemption(tx, intent.id);
        });
        return reply.code(502).send({ error: init.error });
      }
      await sql`update payment_intents set payment_id = ${init.paymentId} where id = ${intent.id}`;
      return { orderId, redirectUrl: init.redirectUrl, pricing };
    },
  );

  /** Dev-only mock subscription (PAYMENT_PROVIDER=mock), no bank call. */
  app.post<{ Body: { planId?: string; quote?: unknown } }>(
    '/api/account/subscription/mock-pay',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (currentPaymentMode() !== 'mock') {
        return reply.code(403).send({ error: 'payments_unavailable' });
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
      if (Number(plan.price_monthly ?? 0) <= 0)
        return reply.code(400).send({ error: 'plan_is_free' });
      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86400000);
      const result = await sql
        .begin(async (tx) => {
          await lockSubscriptionAccount(tx, request.userId);
          const region = await getAccountRegion(request.userId, tx);
          if (!region.countryCode) return { error: 'region_required' };
          const country = await getSubscriptionPricingCountry(request.userId, tx);
          const [active] = await tx`select plan_id from account_subscriptions
          where owner_id = ${request.userId} and kind = ${plan.kind}
            and plan_id = ${planId} and expires_at > now()`;
          if (active) return { error: 'subscription_still_active' };
          const config = await loadSubscriptionPricingConfig(tx);
          const policies = await loadDiscountPolicies(tx);
          const base = quoteSubscriptionPriceWithConfig({
            planId,
            basePrice: plan.price_monthly,
            country,
            config,
          });
          const eligibleDiscount = selectSubscriptionDiscount(
            policies,
            { planId, kind: plan.kind as 'owner' | 'consumer', country },
            base.listAmount,
            { discountsEnabled: config.discountsEnabled },
          );
          const pricing = eligibleDiscount
            ? quoteSubscriptionPriceWithConfig({
                planId,
                basePrice: plan.price_monthly,
                country,
                config,
                discount: eligibleDiscount,
              })
            : base;
          if (!matchesSubscriptionQuote(request.body?.quote, pricing)) {
            return { error: 'subscription_price_changed' };
          }
          const rows = await tx<SubscriptionRow[]>`
          update account_subscriptions set
            plan_id = ${planId},
            commission_rate = ${plan.commission_rate},
            flat_fee = ${plan.flat_fee},
            started_at = ${now.toISOString()},
            expires_at = ${end.toISOString()},
            paid_pricing = ${tx.json(pricing)}
          where owner_id = ${request.userId} and kind = ${plan.kind}
          returning *`;
          const [intent] = await tx<{ id: string }[]>`
          insert into payment_intents
            (user_id, plan_id, subscription_kind, platform, amount, currency, order_id, payment_id, status,
             pricing_base_amount, pricing_coefficient, billing_country_code, pricing_version,
             pricing_list_amount, pricing_source, discount_id, discount_code, discount_amount)
          values
            (${request.userId}, ${planId}, ${plan.kind}, 'web', ${pricing.amount}, ${pricing.currency},
             ${crypto.randomInt(1000000, 9999999)}, 'mock_' || gen_random_uuid()::text, 'completed',
             ${pricing.baseAmount}, ${pricing.coefficient}, ${pricing.countryCode}, ${pricing.version},
             ${pricing.listAmount}, ${pricing.priceSource},
             ${eligibleDiscount?.id ?? null}, ${pricing.discountCode},
             ${pricing.discountCode ? pricing.discountAmount : null}) returning id`;
          if (eligibleDiscount) {
            // Throws (and rolls the transaction back) if the global cap was
            // consumed by a concurrent checkout.
            await reserveDiscount(tx, {
              discount: eligibleDiscount,
              userId: request.userId,
              intentId: intent.id,
              amount: pricing.discountAmount,
            });
            await completeDiscountRedemption(tx, intent.id);
          }
          // The mock gateway simulates a US issuer, never the user's map selection.
          await recordBillingCountry(tx, request.userId, 'US', 'mock', intent.id);
          return { subscription: rows[0], pricing };
        })
        .catch((error: unknown) => {
          if ((error as Error).message === 'discount_limit_reached') {
            return { error: 'discount_limit_reached' as const };
          }
          throw error;
        });
      if ('error' in result) {
        const code = result.error ?? 'checkout_failed';
        const status = code.startsWith('discount_') ? 400 : 409;
        return reply.code(status).send({ error: code });
      }
      return { success: true, ...result };
    },
  );
}
