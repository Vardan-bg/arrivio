import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { config } from '../config';
import { bookTicketTx, type TicketRow } from '../lib/booking';
import { calculateFeesStatic } from '../lib/fees';
import { getPaymentDetails, initPayment, refundPayment } from '../lib/ameria';
import { lockSubscriptionAccount, recordBillingCountry } from '../lib/subscription-pricing';

type IntentStatus = 'pending' | 'processing' | 'completed' | 'failed';

type PaymentIntentRow = {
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
  status: IntentStatus;
  ticket_id: string | null;
  error: string | null;
  billing_country_code: string | null;
  pricing_version: string | null;
  pricing_base_amount: number | null;
  pricing_coefficient: number | null;
};

function appRedirect(
  intent: PaymentIntentRow,
  status: 'success' | 'failed',
  error?: string,
): string {
  const params = new URLSearchParams({ status, orderId: String(intent.order_id) });
  if (intent.queue_id) params.set('queueId', intent.queue_id);
  if (intent.ticket_id) params.set('ticketId', intent.ticket_id);
  if (intent.org_id) params.set('orgId', intent.org_id);
  if (intent.plan_id && !intent.queue_id) {
    params.set('planId', intent.plan_id);
    // Which product the checkout bought, so the app routes back to that area's
    // subscription screen instead of guessing from the session role.
    params.set('kind', intent.subscription_kind === 'consumer' ? 'consumer' : 'owner');
  }
  if (error) params.set('error', error);
  const base =
    intent.platform === 'native'
      ? `${config.appDeepLinkScheme}://payment/callback`
      : `${config.appWebUrl}/payment/callback`;
  return `${base}?${params.toString()}`;
}

/**
 * H3: fees come from the queue owner's account subscription, so personal
 * (org-less) queues get the same rates as the rest of the account.
 */
async function accountRates(
  ownerId: string | null,
): Promise<{ commissionRate: number; flatFee: number }> {
  if (!ownerId) return { commissionRate: 0.03, flatFee: 0.5 };
  const rows = await sql<{ commission_rate: number | null; flat_fee: number | null }[]>`
    select commission_rate, flat_fee from account_subscriptions
    where owner_id = ${ownerId} and kind = 'owner'`;
  return {
    commissionRate: Number(rows[0]?.commission_rate ?? 0.03),
    flatFee: Number(rows[0]?.flat_fee ?? 0.5),
  };
}

export async function paymentRoutes(app: FastifyInstance) {
  /*
   * FROZEN: ticket payments.
   *
   * A paid queue is informational — the customer pays the organizer at the
   * venue, and the platform collects no ticket money. The ticket endpoints
   * below (`/initiate`, `/mock-pay`, `/refund`) are therefore unused by the
   * app and kept only as a starting point for a future payout model
   * (sub-merchant / holdback). Do not wire client code back to them without
   * that decision; see TASKS.md §J and the payout notes.
   *
   * Still live here: `/ameria/callback` (subscription finalize) and
   * `/status/:orderId` (subscription checkout polling). Account-subscription
   * checkout itself lives in routes/account.ts.
   */

  /**
   * Start a paid booking. Server is the source of truth for price/currency:
   * they are read from the queues table, never from the client.
   */
  app.post<{
    Body: {
      queueId?: string;
      slotStart?: string;
      slotEnd?: string;
      assignmentId?: string | null;
      platform?: 'web' | 'native';
    };
  }>('/api/payments/initiate', { preHandler: app.requireAuth }, async (request, reply) => {
    const { queueId, slotStart, slotEnd, assignmentId, platform } = request.body ?? {};
    if (!queueId) {
      return reply.code(400).send({ error: 'queueId is required' });
    }

    const queues = await sql`
      select id, organization_id, is_paid, ticket_price, currency, status
      from queues where id = ${queueId}`;
    const queue = queues[0];
    if (!queue || !queue.is_paid || !queue.ticket_price || queue.ticket_price <= 0) {
      return reply.code(400).send({ error: 'Queue is not a paid queue' });
    }
    if (queue.status !== 'active') {
      return reply.code(400).send({ error: 'Queue is not active' });
    }

    // Early double-booking check (re-checked in the finalize transaction).
    const active = await sql`
      select count(*)::int as c from tickets
      where queue_id = ${queueId} and user_id = ${request.userId}
        and status in ('waiting', 'called', 'in_progress')`;
    if ((active[0]?.c ?? 0) > 0) {
      return reply.code(409).send({ error: 'You already have an active ticket' });
    }

    const orderIdRows = await sql`select nextval('ameria_order_id_seq')::bigint as v`;
    const orderId = Number(orderIdRows[0].v);

    const inserted = await sql<PaymentIntentRow[]>`
      insert into payment_intents (
        user_id, queue_id, assignment_id, slot_start, slot_end,
        platform, amount, currency, order_id, status
      ) values (
        ${request.userId}, ${queueId}, ${assignmentId ?? null},
        ${slotStart ?? null}, ${slotEnd ?? null},
        ${platform === 'native' ? 'native' : 'web'},
        ${queue.ticket_price}, ${queue.currency}, ${orderId}, 'pending'
      )
      returning *`;
    const intent = inserted[0];

    const init = await initPayment({
      amount: intent.amount,
      currency: intent.currency,
      orderId,
      description: 'attnd.io booking',
      backUrl: `${config.publicApiUrl}/api/payments/ameria/callback`,
      opaque: intent.id,
    });
    if (!init.ok) {
      await sql`update payment_intents set status = 'failed', error = ${init.error} where id = ${intent.id}`;
      return reply.code(502).send({ error: init.error });
    }

    await sql`update payment_intents set payment_id = ${init.paymentId} where id = ${intent.id}`;
    return { orderId, redirectUrl: init.redirectUrl };
  });

  /**
   * Ameria BackURL target. The bank redirects the user's browser here after
   * the hosted payment page. Payment is verified SERVER-SIDE via
   * GetPaymentDetails; the query params alone are never trusted. After
   * processing, the user is redirected back into the app (web or deep link).
   */
  app.get<{
    Querystring: {
      paymentID?: string;
      orderID?: string;
      resposneCode?: string;
      opaque?: string;
    };
  }>('/api/payments/ameria/callback', async (request, reply) => {
    const { paymentID, orderID, resposneCode, opaque } = request.query;

    const rows = orderID
      ? await sql<
          PaymentIntentRow[]
        >`select * from payment_intents where order_id = ${Number(orderID)}`
      : opaque
        ? await sql<PaymentIntentRow[]>`select * from payment_intents where id = ${opaque}`
        : [];
    const intent = rows[0];
    if (!intent) {
      return reply.code(404).send({ error: 'Unknown payment' });
    }

    // Idempotency: bank/user can hit the BackURL more than once.
    if (intent.status === 'completed') {
      return reply.redirect(appRedirect(intent, 'success'));
    }
    if (intent.status === 'failed') {
      return reply.redirect(appRedirect(intent, 'failed', intent.error ?? undefined));
    }

    const bankCode = resposneCode ?? '';
    if (bankCode && bankCode !== '00') {
      await sql`update payment_intents set status = 'failed', error = ${'Bank declined (code ' + bankCode + ')'}
                where id = ${intent.id} and status = 'pending'`;
      return reply.redirect(appRedirect(intent, 'failed', 'Payment declined'));
    }

    // Claim the intent so concurrent callbacks can't both finalize.
    const claimed = await sql<PaymentIntentRow[]>`
      update payment_intents set status = 'processing'
      where id = ${intent.id} and status = 'pending'
      returning *`;
    const current = claimed[0];
    if (!current) {
      const refreshed = await sql<PaymentIntentRow[]>`
        select * from payment_intents where id = ${intent.id}`;
      const done = refreshed[0];
      return reply.redirect(
        appRedirect(
          done ?? intent,
          done?.status === 'completed' ? 'success' : 'failed',
          done?.error ?? undefined,
        ),
      );
    }

    // The browser cannot substitute a different gateway payment for this intent.
    const paymentId = current.payment_id ?? paymentID;
    if (!paymentId) {
      await sql`update payment_intents set status = 'failed', error = 'Missing payment id' where id = ${current.id}`;
      return reply.redirect(appRedirect(current, 'failed', 'Missing payment id'));
    }

    // Server-side verification against the gateway.
    let details;
    try {
      details = await getPaymentDetails(paymentId);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await sql`update payment_intents set status = 'failed', error = ${msg} where id = ${current.id}`;
      return reply.redirect(appRedirect(current, 'failed', 'Could not verify payment'));
    }
    if (
      (details.orderId != null && details.orderId !== Number(current.order_id)) ||
      (!config.ameria.testOverride &&
        details.currency != null &&
        ![
          current.currency,
          ({ USD: '840', AMD: '051', EUR: '978', RUB: '643' } as Record<string, string>)[
            current.currency
          ],
        ].includes(details.currency))
    ) {
      await sql`update payment_intents set status = 'failed', error = 'Payment identity mismatch' where id = ${current.id}`;
      return reply.redirect(appRedirect(current, 'failed', 'Payment identity mismatch'));
    }
    if (!details.paid) {
      await sql`update payment_intents set status = 'failed', error = ${details.state} where id = ${current.id}`;
      return reply.redirect(appRedirect(current, 'failed', 'Payment not completed'));
    }
    // Amount check (skipped in sandbox override mode, where the bank charges 10 AMD).
    if (!config.ameria.testOverride && details.amount != null) {
      if (
        !Number.isFinite(Number(details.amount)) ||
        Math.abs(Number(details.amount) - Number(current.amount)) > 0.005
      ) {
        await sql`update payment_intents set status = 'failed', error = 'Amount mismatch' where id = ${current.id}`;
        return reply.redirect(appRedirect(current, 'failed', 'Payment amount mismatch'));
      }
    }

    // The account was deleted between checkout start and the callback (I11
    // keeps the intent with a null user). Nothing can be delivered, so refund
    // and fail the intent instead of finalizing against a dead account.
    if (!current.user_id) {
      const refund = await refundPayment(paymentId, Number(current.amount)).catch(() => null);
      const note = refund && refund.ok ? 'Payment was refunded.' : 'Contact support for a refund.';
      await sql`update payment_intents set status = 'failed', error = 'Account deleted' where id = ${current.id}`;
      return reply.redirect(appRedirect(current, 'failed', `Account deleted. ${note}`));
    }
    // Captured for the finalize closure below (TS resets property narrowing
    // inside a closure, so the string branch must be pinned to a const).
    const payerUserId = current.user_id;

    // Finalize: fees + ticket (or subscription) + payment columns + intent, one transaction.
    if (current.plan_id && !current.queue_id) {
      // Account subscription finalize: apply the plan to the account atomically.
      const planRows = await sql<{ commission_rate: number | null; flat_fee: number | null }[]>`
        select commission_rate, flat_fee from subscription_plans where id = ${current.plan_id}`;
      const plan = planRows[0];
      if (!plan) {
        await sql`update payment_intents set status = 'failed', error = 'Invalid plan' where id = ${current.id}`;
        return reply.redirect(appRedirect(current, 'failed', 'Invalid plan'));
      }
      try {
        await sql.begin(async (tx) => {
          await lockSubscriptionAccount(tx, payerUserId);
          // Retain the accepted quote for this period. Bank country only affects future quotes.
          // Missing/invalid issuer data grants no regional price on subsequent purchases.
          if (
            details.orderId === Number(current.order_id) &&
            details.amount != null &&
            Math.abs(Number(details.amount) - Number(current.amount)) <= 0.005 &&
            details.currency != null &&
            !config.ameria.testOverride
          ) {
            await recordBillingCountry(
              tx,
              payerUserId,
              details.issuerCountry ?? null,
              'ameria',
              current.id,
            );
          }
          const now = new Date();
          const end = new Date(now.getTime() + 30 * 86400000);
          const kind = current.subscription_kind === 'consumer' ? 'consumer' : 'owner';
          await tx`
            insert into account_subscriptions
              (owner_id, kind, plan_id, commission_rate, flat_fee, started_at, expires_at, paid_pricing)
            values
              (${current.user_id}, ${kind}, ${current.plan_id},
               ${plan.commission_rate}, ${plan.flat_fee}, ${now.toISOString()}, ${end.toISOString()},
               ${
                 current.pricing_version
                   ? tx.json({
                       countryCode: current.billing_country_code,
                       coefficient: Number(current.pricing_coefficient),
                       version: current.pricing_version,
                       baseAmount: Number(current.pricing_base_amount),
                       amount: Number(current.amount),
                       currency: current.currency,
                     })
                   : null
               })
            on conflict (owner_id, kind) do update set
              plan_id = excluded.plan_id,
              commission_rate = excluded.commission_rate,
              flat_fee = excluded.flat_fee,
              started_at = excluded.started_at,
              expires_at = excluded.expires_at,
              paid_pricing = excluded.paid_pricing`;
          await tx`
            update payment_intents set status = 'completed', payment_id = ${paymentId}, updated_at = now()
            where id = ${current.id}`;
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await sql`update payment_intents set status = 'failed', error = ${msg} where id = ${current.id}`;
        return reply.redirect(appRedirect(current, 'failed', msg));
      }
      const doneRows = await sql<PaymentIntentRow[]>`
        select * from payment_intents where id = ${current.id}`;
      return reply.redirect(appRedirect(doneRows[0] ?? current, 'success'));
    }

    // Ticket payment finalize.
    const rates = await accountRates(
      (
        await sql<
          { owner_id: string }[]
        >`select owner_id from queues where id = ${current.queue_id}`
      )[0]?.owner_id ?? null,
    );
    const { platformFee, orgPayout } = calculateFeesStatic(
      Number(current.amount),
      rates.commissionRate,
      rates.flatFee,
    );

    let finalized: { ticket: TicketRow } | { error: string };
    try {
      finalized = await sql.begin(async (tx) => {
        const booked = await bookTicketTx(tx, {
          queueId: current.queue_id!,
          userId: payerUserId,
          assignmentId: current.assignment_id,
          slotStart: current.slot_start ? new Date(current.slot_start) : null,
          slotEnd: current.slot_end ? new Date(current.slot_end) : null,
        });
        if (!booked.ok) {
          return { error: booked.error };
        }
        await tx`
          update tickets set
            payment_status = 'paid',
            payment_id = ${paymentId},
            amount_paid = ${current.amount},
            platform_fee = ${platformFee},
            org_payout = ${orgPayout},
            currency = ${current.currency}
          where id = ${booked.ticket.id}`;
        await tx`
          update payment_intents set status = 'completed', ticket_id = ${booked.ticket.id}
          where id = ${current.id}`;
        return { ticket: booked.ticket };
      });
    } catch (e) {
      finalized = { error: e instanceof Error ? e.message : String(e) };
    }

    if ('error' in finalized) {
      // Booking failed AFTER money was captured: auto-refund.
      const refund = await refundPayment(paymentId, Number(current.amount)).catch(() => null);
      const note = refund && refund.ok ? 'Payment was refunded.' : 'Contact support for a refund.';
      await sql`update payment_intents set status = 'failed', error = ${finalized.error} where id = ${current.id}`;
      return reply.redirect(appRedirect(current, 'failed', `${finalized.error} ${note}`));
    }

    const doneRows = await sql<PaymentIntentRow[]>`
      select * from payment_intents where id = ${current.id}`;
    return reply.redirect(appRedirect(doneRows[0] ?? current, 'success'));
  });

  /**
   * Dev-only mock payment + booking (payment provider = mock). Mirrors the
   * Ameria finalize path but skips the bank round-trip. Disabled unless
   * PAYMENT_PROVIDER=mock.
   */
  app.post<{
    Body: {
      queueId?: string;
      assignmentId?: string | null;
      slotStart?: string | null;
      slotEnd?: string | null;
    };
  }>('/api/payments/mock-pay', { preHandler: app.requireAuth }, async (request, reply) => {
    if (config.paymentProvider !== 'mock') {
      return reply.code(404).send({ error: 'Not found' });
    }

    const { queueId, assignmentId, slotStart, slotEnd } = request.body ?? {};
    if (!queueId) {
      return reply.code(400).send({ error: 'queueId is required' });
    }

    const queueRows = await sql<
      {
        organization_id: string | null;
        owner_id: string;
        is_paid: boolean;
        ticket_price: number | null;
        currency: string;
        status: string;
      }[]
    >`
      select organization_id, owner_id, is_paid, ticket_price, currency, status
      from queues where id = ${queueId}`;
    const queue = queueRows[0];
    if (!queue || queue.status !== 'active') {
      return reply.code(400).send({ error: 'Queue is not active' });
    }
    if (!queue.is_paid || !queue.ticket_price || queue.ticket_price <= 0) {
      return reply.code(400).send({ error: 'Queue is not a paid queue' });
    }

    const rates = await accountRates(queue.owner_id);
    const amount = Number(queue.ticket_price);
    const { platformFee, orgPayout } = calculateFeesStatic(
      amount,
      rates.commissionRate,
      rates.flatFee,
    );

    try {
      const booked = await sql.begin(async (tx) => {
        const result = await bookTicketTx(tx, {
          queueId,
          userId: request.userId,
          assignmentId: assignmentId ?? null,
          slotStart: slotStart ? new Date(slotStart) : null,
          slotEnd: slotEnd ? new Date(slotEnd) : null,
        });
        if (!result.ok) {
          return result;
        }
        await tx`
          update tickets set
            payment_status = 'paid',
            payment_id = ${'mock_' + crypto.randomUUID()},
            amount_paid = ${amount},
            platform_fee = ${platformFee},
            org_payout = ${orgPayout},
            currency = ${queue.currency}
          where id = ${result.ticket.id}`;
        return result;
      });
      if (!booked.ok) {
        const code = booked.code === 'active_ticket' ? 409 : 400;
        return reply.code(code).send({ error: booked.error });
      }
      return { success: true, ticket: booked.ticket };
    } catch (e) {
      return reply.code(500).send({ error: e instanceof Error ? e.message : String(e) });
    }
  });

  /** Client polls this after being redirected back from the bank. */
  app.get<{ Params: { orderId: string } }>(
    '/api/payments/status/:orderId',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const rows = await sql<PaymentIntentRow[]>`
        select * from payment_intents where order_id = ${Number(request.params.orderId)}`;
      const intent = rows[0];
      if (!intent || intent.user_id !== request.userId) {
        return reply.code(404).send({ error: 'Not found' });
      }
      return {
        status: intent.status,
        ticketId: intent.ticket_id,
        queueId: intent.queue_id,
        orgId: intent.org_id,
        planId: intent.plan_id,
        error: intent.error,
      };
    },
  );

  /**
   * Refund a paid ticket. Authorization is enforced server-side: only the
   * queue owner or the organization owner may refund.
   */
  app.post<{ Body: { ticketId?: string } }>(
    '/api/payments/refund',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { ticketId } = request.body ?? {};
      if (!ticketId) {
        return reply.code(400).send({ error: 'ticketId is required' });
      }
      const rows = await sql`
        select t.id, t.payment_id, t.amount_paid, t.payment_status,
               q.owner_id as queue_owner_id, o.owner_id as org_owner_id
        from tickets t
        join queues q on q.id = t.queue_id
        left join organizations o on o.id = q.organization_id
        where t.id = ${ticketId}`;
      const row = rows[0];
      if (!row) {
        return reply.code(404).send({ error: 'Ticket not found' });
      }
      if (row.queue_owner_id !== request.userId && row.org_owner_id !== request.userId) {
        return reply.code(403).send({ error: 'Only the organization owner can refund' });
      }
      if (row.payment_status !== 'paid' || !row.payment_id || row.amount_paid == null) {
        return reply.code(400).send({ error: 'Ticket is not in a refundable state' });
      }

      // Mock provider (dev): no bank call, just mark refunded.
      if (config.paymentProvider !== 'mock') {
        const result = await refundPayment(row.payment_id, Number(row.amount_paid));
        if (!result.ok) {
          return reply.code(502).send({ error: result.error });
        }
      }
      await sql`update tickets set payment_status = 'refunded' where id = ${ticketId}`;
      return { success: true };
    },
  );
}
