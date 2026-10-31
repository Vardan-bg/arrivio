import type { FastifyBaseLogger } from 'fastify';
import { sql } from '../db';
import { config } from '../config';
import { reportHeartbeat } from './heartbeat';
import { cancelPayment, confirmPayment, getPaymentDetails, refundPayment } from './ameria';
import { lockSubscriptionAccount, recordBillingCountry } from './subscription-pricing';
import {
  completeDiscountRedemption,
  loadSubscriptionPricingConfig,
  releaseDiscountRedemption,
} from './subscription-price-config';
import {
  normalizeBillingCountry,
  quoteSubscriptionPriceWithConfig,
} from '../shared/subscription-pricing';

export type PaymentIntentRow = {
  id: string;
  user_id: string | null;
  queue_id: string | null;
  org_id: string | null;
  plan_id: string | null;
  subscription_kind: string | null;
  assignment_id: string | null;
  slot_start: string | null;
  slot_end: string | null;
  platform: string;
  amount: number;
  currency: string;
  order_id: number;
  payment_id: string | null;
  status: 'pending' | 'processing' | 'authorized' | 'completed' | 'failed';
  ticket_id: string | null;
  error: string | null;
  billing_country_code: string | null;
  pricing_version: string | null;
  pricing_base_amount: number | null;
  pricing_coefficient: number | null;
  pricing_list_amount: number | null;
  pricing_source: string | null;
  discount_id: string | null;
  discount_code: string | null;
  discount_amount: number | null;
  payment_flow: 'single' | 'two_step';
  authorized_amount: number | null;
  location_country_code: string | null;
  issuer_country: string | null;
  capture_requested_at: string | null;
  cancel_requested_at: string | null;
  refund_requested_at: string | null;
  confirmed_at: string | null;
  released_at: string | null;
  expires_at: string | null;
};

/** Shared by legacy callbacks and durable two-step recovery. No external calls in this transaction. */
export async function finalizeSubscriptionPayment(
  current: PaymentIntentRow,
  issuerCountry: string | null,
) {
  if (!current.user_id) throw new Error('Account deleted');
  const userId = current.user_id;
  await sql.begin(async (tx) => {
    await lockSubscriptionAccount(tx, userId);
    const [locked] =
      await tx`select status from payment_intents where id = ${current.id} for update`;
    if (locked?.status === 'completed') return;
    const [plan] =
      await tx`select commission_rate, flat_fee from subscription_plans where id = ${current.plan_id}`;
    if (!plan) throw new Error('Invalid plan');
    await recordBillingCountry(tx, userId, issuerCountry, 'ameria', current.id);
    const now = new Date();
    const end = new Date(now.getTime() + 30 * 86400000);
    const kind = current.subscription_kind === 'consumer' ? 'consumer' : 'owner';
    const listAmount = Number(current.pricing_list_amount ?? current.amount);
    const regionalSnapshot = current.pricing_list_amount != null;
    const snapshot = current.pricing_version
      ? {
          countryCode: current.billing_country_code,
          coefficient: Number(current.pricing_coefficient),
          version: current.pricing_version,
          baseAmount: Number(current.pricing_base_amount),
          amount: Number(current.amount),
          currency: current.currency,
          // Legacy pre-discount intents must keep their six-field snapshot.
          ...(regionalSnapshot
            ? {
                listAmount,
                holdAmount: Math.max(Number(current.pricing_base_amount), listAmount),
                priceSource: (current.pricing_source ?? 'band') as
                  | 'standard'
                  | 'band'
                  | 'override',
                priceSourceLabel: null,
                discountAmount: Number(current.discount_amount ?? 0),
                discountCode: current.discount_code,
                discountLabel: null,
              }
            : {}),
        }
      : null;
    await completeDiscountRedemption(tx, current.id);
    await tx`insert into account_subscriptions
      (owner_id, kind, plan_id, commission_rate, flat_fee, started_at, expires_at, paid_pricing)
      values (${userId}, ${kind}, ${current.plan_id}, ${plan.commission_rate}, ${plan.flat_fee},
        ${now.toISOString()}, ${end.toISOString()}, ${snapshot ? tx.json(snapshot) : null})
      on conflict (owner_id, kind) do update set plan_id = excluded.plan_id,
        commission_rate = excluded.commission_rate, flat_fee = excluded.flat_fee,
        started_at = excluded.started_at, expires_at = excluded.expires_at, paid_pricing = excluded.paid_pricing`;
    await tx`update payment_intents set status = 'completed', error = null,
      confirmed_at = coalesce(confirmed_at, now()), updated_at = now() where id = ${current.id}`;
  });
}

const equalMoney = (a: unknown, b: unknown) =>
  a != null &&
  b != null &&
  Number.isFinite(Number(a)) &&
  Number.isFinite(Number(b)) &&
  Math.round(Number(a) * 100) === Math.round(Number(b) * 100);

/** A committed lease serializes callbacks and workers. Capture/refund markers survive crashes. */
export async function reconcileSubscriptionPayment(id: string): Promise<void> {
  const [intent] = await sql<PaymentIntentRow[]>`update payment_intents
    set reconcile_after = now() + interval '90 seconds'
    where id = ${id} and payment_flow = 'two_step'
      and status in ('pending', 'processing', 'authorized')
      and (reconcile_after is null or reconcile_after <= now())
    returning *`;
  if (!intent) return;
  try {
    if (!intent.payment_id) return; // InitPayment may still be in flight.
    let details = await getPaymentDetails(intent.payment_id);
    const currencyOK =
      details.currency === intent.currency ||
      details.currency ===
        ({ USD: '840', AMD: '051', EUR: '978', RUB: '643' } as Record<string, string>)[
          intent.currency
        ];
    // Never operate on a transaction whose identity has not been established.
    if (details.orderId !== Number(intent.order_id) || !currencyOK) {
      await sql`update payment_intents set error = 'payment_identity_unverified' where id = ${id}`;
      return;
    }
    const issuer =
      normalizeBillingCountry(details.issuerCountry) ??
      normalizeBillingCountry(intent.issuer_country);
    await sql`update payment_intents set issuer_country = ${issuer} where id = ${id}`;
    intent.issuer_country = issuer;
    if (
      details.reversed ||
      (details.refunded &&
        Number(details.refundedAmount) > 0 &&
        Number(details.refundedAmount) >= Number(details.depositedAmount ?? details.amount))
    ) {
      await sql.begin(async (tx) => {
        await tx`update payment_intents set status = 'failed', released_at = now(),
          error = coalesce(error, 'hold_released'), updated_at = now() where id = ${id}`;
        await releaseDiscountRedemption(tx, id);
      });
      return;
    }
    if (details.paid) {
      const deposited = details.depositedAmount ?? details.amount;
      if (
        intent.capture_requested_at &&
        !intent.cancel_requested_at &&
        !intent.refund_requested_at &&
        equalMoney(deposited, intent.amount) &&
        issuer === intent.location_country_code &&
        issuer === intent.billing_country_code &&
        intent.user_id
      ) {
        const [available] =
          await sql`select exists(select 1 from profiles where id=${intent.user_id})
          and exists(select 1 from subscription_plans where id=${intent.plan_id}) as ok`;
        if (available?.ok) {
          // A database error or uncertain commit is retried as fulfillment, never compensated blindly.
          await finalizeSubscriptionPayment(intent, issuer);
          return;
        }
      }
      // A one-step merchant misconfiguration must not silently collect the maximum hold.
      if (!Number.isFinite(Number(deposited)) || Number(deposited) <= 0) return;
      if (Number(details.refundedAmount ?? 0) >= Number(deposited)) {
        await sql.begin(async (tx) => {
          await tx`update payment_intents set status = 'failed', released_at = now(),
            error = coalesce(error, 'payment_refunded'), updated_at = now() where id = ${id}`;
          await releaseDiscountRedemption(tx, id);
        });
        return;
      }
      if (!intent.refund_requested_at) {
        await sql`update payment_intents set refund_requested_at = now(), error = 'refund_pending' where id = ${id}`;
        await refundPayment(intent.payment_id, Number(deposited));
        // Only a subsequent gateway status establishes the refund outcome. Never blindly repeat it.
      }
      return;
    }
    if (details.orderStatus === 4) {
      await sql`update payment_intents set error = 'refund_pending' where id = ${id}`;
      return;
    }
    if (details.orderStatus === 6) {
      await sql.begin(async (tx) => {
        await tx`update payment_intents set status = 'failed', error = 'payment_declined', updated_at = now() where id = ${id}`;
        await releaseDiscountRedemption(tx, id);
      });
      return;
    }
    const expired = !intent.expires_at || new Date(intent.expires_at).getTime() <= Date.now();
    if (!details.authorized && !expired) return;
    const [profile] = intent.user_id
      ? await sql`select id from profiles where id = ${intent.user_id}`
      : [];
    let reason: string | null = expired
      ? 'hold_expired'
      : !profile
        ? 'account_unavailable'
        : !issuer
          ? 'bank_country_unavailable'
          : issuer !== intent.location_country_code
            ? 'bank_country_mismatch'
            : issuer !== intent.billing_country_code
              ? 'billing_country_review_required'
              : !equalMoney(details.approvedAmount ?? details.amount, intent.authorized_amount)
                ? 'hold_amount_mismatch'
                : null;
    if (!reason && issuer) {
      const config = await loadSubscriptionPricingConfig(sql);
      const currentQuote = quoteSubscriptionPriceWithConfig({
        planId: intent.plan_id ?? '',
        basePrice: intent.pricing_base_amount,
        country: issuer,
        config,
      });
      // With a discount, `amount` is below the list price; compare the current
      // policy against the snapshotted list price, then the stored final charge.
      const expectedList = Number(intent.pricing_list_amount ?? intent.amount);
      if (
        !equalMoney(currentQuote.listAmount, expectedList) ||
        Number(intent.amount) > Number(expectedList) ||
        Number(intent.amount) > Number(intent.authorized_amount)
      )
        reason = 'subscription_price_changed';
    }
    if (intent.cancel_requested_at) reason = intent.error ?? 'hold_released';
    if (reason) {
      await sql`update payment_intents set status = 'authorized', cancel_requested_at = coalesce(cancel_requested_at, now()),
        error = ${reason} where id = ${id}`;
      await cancelPayment(intent.payment_id);
      const released = await getPaymentDetails(intent.payment_id);
      if (
        released.orderId === Number(intent.order_id) &&
        (released.reversed ||
          (released.refunded &&
            Number(released.refundedAmount) > 0 &&
            Number(released.refundedAmount) >= Number(released.depositedAmount ?? released.amount)))
      ) {
        await sql.begin(async (tx) => {
          await tx`update payment_intents set status = 'failed', released_at = now(), updated_at = now() where id = ${id}`;
          await releaseDiscountRedemption(tx, id);
        });
      }
      return;
    }
    if (intent.capture_requested_at) return; // Unknown result: poll, never capture twice.
    const marked =
      await sql`update payment_intents set status = 'authorized', capture_requested_at = now(),
      error = null where id = ${id} and capture_requested_at is null and cancel_requested_at is null
      and status in ('pending', 'processing', 'authorized') returning id`;
    if (!marked.length) return;
    await confirmPayment(intent.payment_id, Number(intent.amount));
    details = await getPaymentDetails(intent.payment_id);
    if (
      details.paid &&
      details.orderId === Number(intent.order_id) &&
      (details.currency === intent.currency ||
        details.currency ===
          ({ USD: '840', AMD: '051', EUR: '978', RUB: '643' } as Record<string, string>)[
            intent.currency
          ]) &&
      equalMoney(details.depositedAmount ?? details.amount, intent.amount)
    ) {
      // Reconciliation owns completion, including retries if the database becomes unavailable.
      await finalizeSubscriptionPayment(intent, issuer);
    }
  } catch {
    // Do not store provider errors, raw bank responses, card data or credentials.
    await sql`update payment_intents set error = coalesce(error, 'payment_reconciling') where id = ${id} and status in ('pending', 'processing', 'authorized')`;
  } finally {
    await sql`update payment_intents set reconcile_after = now() + interval '5 seconds', updated_at = now()
      where id = ${id} and status in ('pending', 'processing', 'authorized')`;
  }
}

export async function sweepSubscriptionPayments() {
  const rows = await sql<{ id: string }[]>`select id from payment_intents
    where payment_flow = 'two_step' and status in ('pending', 'processing', 'authorized')
      and payment_id is not null and (reconcile_after is null or reconcile_after <= now())
    order by created_at limit 25`;
  for (const row of rows) await reconcileSubscriptionPayment(row.id);
}
let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
export function startSubscriptionPaymentScheduler(log: FastifyBaseLogger) {
  const run = async () => {
    if (running) return;
    if (config.paymentProvider !== 'ameria') {
      reportHeartbeat('subscriptionPayments');
      return;
    }
    running = true;
    try {
      await sweepSubscriptionPayments();
      reportHeartbeat('subscriptionPayments');
    } catch {
      log.error('Subscription payment reconciliation failed');
      reportHeartbeat('subscriptionPayments', 'fail');
    } finally {
      running = false;
    }
  };
  void run();
  timer = setInterval(() => void run(), 15000);
  timer.unref();
}
export function stopSubscriptionPaymentScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
