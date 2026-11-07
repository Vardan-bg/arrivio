import { readServiceMonitoring } from '../lib/service-monitoring';
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { sql } from '../db';
import { lockSubscriptionAccount } from '../lib/subscription-pricing';
import { normalizeBillingCountry } from '../shared/subscription-pricing';
import { isAdmin } from '../lib/orgs';

/**
 * Platform operations console (metrics, billing, moderation, health signals).
 * Admin-only (`profiles.is_admin`) — the org-review surface stays
 * `is_admin || is_reviewer`, but these are platform-wide reads.
 *
 * Console reads aggregate existing records. Payment-country corrections and
 * promotion management are explicit, admin-only mutations.
 */

const QUEUE_STATUSES = ['active', 'paused', 'closed'] as const;
const PROMO_KINDS = ['owner', 'consumer'] as const;
const PROMO_MAX_DAYS = 3650;

type PromoKind = (typeof PROMO_KINDS)[number];

type PromoCampaignRow = {
  id: string;
  label: string;
  kind: PromoKind;
  plan_id: string;
  delay_days: number;
  duration_days: number;
  title: string | null;
  body: string | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
};

function promoText(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

type SeriesRow = {
  date: string;
  users: number;
  orgs: number;
  queues: number;
  bookings: number;
  rsvps: number;
};

type TotalsRow = {
  users: number;
  orgs: number;
  queues: number;
  active_queues: number;
  bookings_7d: number;
  bookings_30d: number;
  rsvps_7d: number;
  rsvps_30d: number;
};

type SignalsRow = {
  stuck_payments: number;
  failed_notifications: number;
  notification_backlog: number;
  email_failures: number;
  unstaffed_queues: number;
};

type SubscriptionRow = {
  plan_id: string;
  kind: string;
  name: string;
  total: number;
  active: number;
};

async function denyNonAdmin(request: FastifyRequest, reply: FastifyReply) {
  if (!(await isAdmin(request.userId))) {
    reply.code(403).send({ error: 'forbidden' });
    return true;
  }
  return false;
}

export async function adminRoutes(app: FastifyInstance) {
  /**
   * One payload for the console home: a continuous daily series (zero-filled
   * through `generate_series`), all-time totals, subscription conversion and
   * health signals. `days` is clamped to 1..90.
   */
  app.get<{ Querystring: { days?: string } }>(
    '/api/admin/dashboard',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const denied = await denyNonAdmin(request, reply);
      if (denied) return denied;
      const days = Math.min(Math.max(Number(request.query.days) || 30, 1), 90);

      const [series, totalsRows, signalsRows, subscriptions] = await Promise.all([
        sql<SeriesRow[]>`
          with span as (
            select generate_series(
              (now() - (${days} - 1 || ' days')::interval)::date,
              now()::date,
              '1 day'
            )::date as day
          ),
          new_users as (
            select created_at::date as d, count(*)::int as n
            from auth.users
            where created_at >= now() - (${days} || ' days')::interval
            group by 1
          ),
          new_orgs as (
            select created_at::date as d, count(*)::int as n
            from organizations
            where created_at >= now() - (${days} || ' days')::interval
            group by 1
          ),
          new_queues as (
            select created_at::date as d, count(*)::int as n
            from queues
            where created_at >= now() - (${days} || ' days')::interval
            group by 1
          ),
          new_bookings as (
            select coalesce(booking_time, created_at)::date as d, count(*)::int as n
            from tickets
            where coalesce(booking_time, created_at) >= now() - (${days} || ' days')::interval
            group by 1
          ),
          new_rsvps as (
            select created_at::date as d, count(*)::int as n
            from attendance_registrations
            where created_at >= now() - (${days} || ' days')::interval
            group by 1
          )
          select span.day::text as date,
            coalesce(new_users.n, 0) as users,
            coalesce(new_orgs.n, 0) as orgs,
            coalesce(new_queues.n, 0) as queues,
            coalesce(new_bookings.n, 0) as bookings,
            coalesce(new_rsvps.n, 0) as rsvps
          from span
          left join new_users on new_users.d = span.day
          left join new_orgs on new_orgs.d = span.day
          left join new_queues on new_queues.d = span.day
          left join new_bookings on new_bookings.d = span.day
          left join new_rsvps on new_rsvps.d = span.day
          order by span.day`,
        sql<TotalsRow[]>`
          select
            (select count(*)::int from auth.users) as users,
            (select count(*)::int from organizations) as orgs,
            (select count(*)::int from queues) as queues,
            (select count(*)::int from queues where status = 'active') as active_queues,
            (select count(*)::int from tickets
              where coalesce(booking_time, created_at) >= now() - interval '7 days') as bookings_7d,
            (select count(*)::int from tickets
              where coalesce(booking_time, created_at) >= now() - interval '30 days') as bookings_30d,
            (select count(*)::int from attendance_registrations
              where created_at >= now() - interval '7 days') as rsvps_7d,
            (select count(*)::int from attendance_registrations
              where created_at >= now() - interval '30 days') as rsvps_30d`,
        sql<SignalsRow[]>`
          select
            (select count(*)::int from payment_intents
              where status in ('pending', 'processing', 'authorized') and created_at < now() - interval '1 hour') as stuck_payments,
            (select count(*)::int from notifications
              where status = 'failed' and created_at >= now() - interval '7 days') as failed_notifications,
            (select count(*)::int from notifications
              where status = 'pending' and created_at < now() - interval '1 hour') as notification_backlog,
            (select count(*)::int from email_log
              where sent = false and created_at >= now() - interval '7 days') as email_failures,
            (select count(*)::int from queues q
              where q.status = 'active' and not exists (
                select 1 from queue_operators o
                where o.queue_id = q.id and o.status = 'active'
              )) as unstaffed_queues`,
        sql<SubscriptionRow[]>`
          select s.plan_id, p.kind, p.name,
            count(*)::int as total,
            count(*) filter (
              where s.expires_at is null or s.expires_at > now()
            )::int as active
          from account_subscriptions s
          join subscription_plans p on p.id = s.plan_id
          group by s.plan_id, p.kind, p.name, p.sort_order
          order by p.kind, p.sort_order`,
      ]);

      return {
        days,
        series,
        totals: totalsRows[0],
        signals: signalsRows[0],
        subscriptions,
      };
    },
  );

  app.get('/api/admin/health', { preHandler: app.requireAuth }, async (request, reply) => {
    const denied = await denyNonAdmin(request, reply);
    if (denied) return denied;
    return readServiceMonitoring();
  });

  /** Account search for moderation/support. */
  app.get<{
    Querystring: { q?: string; limit?: string; offset?: string };
  }>('/api/admin/users', { preHandler: app.requireAuth }, async (request, reply) => {
    const denied = await denyNonAdmin(request, reply);
    if (denied) return denied;
    const search = request.query.q?.trim() || null;
    const limit = Math.min(Math.max(Number(request.query.limit) || 25, 1), 100);
    const offset = Math.max(Number(request.query.offset) || 0, 0);

    const rows = await sql`
      select u.id, u.email, u.created_at,
        ar.country_code as location_country_code, ar.city as location_area,
        bc.country_code as payment_country_code, bc.source as payment_country_source,
        p.first_name, p.last_name, p.locale,
        p.is_admin, p.is_reviewer, p.is_queue_owner, p.is_operator,
        (select count(*)::int from tickets t where t.user_id = u.id) as ticket_count,
        (select count(*)::int from tickets t
          where t.user_id = u.id
            and t.status in ('waiting', 'called', 'in_progress')) as active_tickets,
        (select o.name from organizations_with_content o
          where o.owner_id = u.id limit 1) as org_name,
        count(*) over()::int as total_count
      from auth.users u
      left join profiles p on p.id = u.id
      left join account_regions ar on ar.owner_id = u.id
      left join account_billing_countries bc on bc.owner_id = u.id
      where (${search}::text is null
        or u.email ilike '%' || ${search} || '%'
        or p.first_name ilike '%' || ${search} || '%'
        or p.last_name ilike '%' || ${search} || '%')
      order by u.created_at desc
      limit ${limit} offset ${offset}`;
    const total = (rows[0] as { total_count?: number } | undefined)?.total_count ?? 0;
    return { users: rows, total };
  });

  /** Audited correction; uses the same account mutex as checkout and bank finalization. */
  app.patch<{
    Params: { userId: string };
    Body: { countryCode?: unknown; expectedCountryCode?: unknown; reason?: unknown };
  }>(
    '/api/admin/users/:userId/payment-country',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const denied = await denyNonAdmin(request, reply);
      if (denied) return denied;
      const userId = request.params.userId;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId))
        return reply.code(400).send({ error: 'invalid_user_id' });
      const country = normalizeBillingCountry(request.body?.countryCode);
      const expected = request.body?.expectedCountryCode;
      const expectedCode = expected === null ? null : normalizeBillingCountry(expected);
      const reason = typeof request.body?.reason === 'string' ? request.body.reason.trim() : '';
      if (!country || (expected !== null && !expectedCode) || !reason || reason.length > 500)
        return reply.code(400).send({ error: 'invalid_country_correction' });
      const result = await sql.begin(async (tx) => {
        await lockSubscriptionAccount(tx, userId);
        const [profile] = await tx`select id from profiles where id=${userId}`;
        if (!profile) return { error: 'user_not_found', status: 404 };
        const [current] =
          await tx`select country_code,source,verified_at from account_billing_countries where owner_id=${userId}`;
        if ((current?.country_code ?? null) !== expectedCode)
          return { error: 'payment_country_changed', status: 409 };
        if (current?.country_code === country) return { bankCountry: current, changed: false };
        const [pending] =
          await tx`select id from payment_intents where user_id=${userId} and plan_id is not null
          and queue_id is null and status in ('pending','processing','authorized') limit 1`;
        if (pending) return { error: 'payment_in_progress', status: 409 };
        await tx`insert into account_billing_country_changes(owner_id,actor_id,previous_country_code,previous_source,country_code,reason)
          values(${userId},${request.userId},${current?.country_code ?? null},${current?.source ?? null},${country},${reason})`;
        const [bankCountry] =
          await tx`insert into account_billing_countries(owner_id,country_code,source,verified_at)
          values(${userId},${country},'admin',now()) on conflict(owner_id) do update set country_code=excluded.country_code,
          source='admin',payment_intent_id=null,verified_at=now() returning country_code,source,verified_at`;
        return { bankCountry, changed: true };
      });
      if ('error' in result) return reply.code(result.status!).send({ error: result.error });
      return result;
    },
  );

  /** Read-only payment-country evidence and bounded history. No provider credentials or raw errors. */
  app.get<{ Params: { userId: string }; Querystring: { limit?: string; offset?: string } }>(
    '/api/admin/users/:userId/payments',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const denied = await denyNonAdmin(request, reply);
      if (denied) return denied;
      const userId = request.params.userId;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId))
        return reply.code(400).send({ error: 'invalid_user_id' });
      const limitInput = Number(request.query.limit ?? 10);
      const offset = Number(request.query.offset ?? 0);
      if (
        !Number.isInteger(limitInput) ||
        limitInput < 1 ||
        !Number.isInteger(offset) ||
        offset < 0 ||
        offset > 100000
      )
        return reply.code(400).send({ error: 'invalid_pagination' });
      const limit = Math.min(limitInput, 50);
      const [user] = await sql`select id, email from auth.users where id = ${userId}`;
      if (!user) return reply.code(404).send({ error: 'user_not_found' });
      const [location, bank, payments, counts, changes] = await Promise.all([
        sql`select country_code, city, source, updated_at from account_regions where owner_id=${userId}`,
        sql`select country_code, source, verified_at from account_billing_countries where owner_id=${userId}`,
        sql`select pi.id, pi.order_id, plan.name as plan_name, pi.subscription_kind as kind,
          pi.status, pi.payment_flow, pi.amount::float8 as agreed_amount,
          pi.authorized_amount::float8 as authorized_amount, pi.currency,
          pi.location_country_code as selected_country, pi.issuer_country,
          pi.created_at, pi.expires_at, pi.capture_requested_at, pi.cancel_requested_at,
          pi.refund_requested_at, pi.confirmed_at, pi.released_at
          from payment_intents pi left join subscription_plans plan on plan.id=pi.plan_id
          where pi.user_id=${userId} and pi.plan_id is not null and pi.queue_id is null
          order by pi.created_at desc, pi.id desc limit ${limit} offset ${offset}`,
        sql`select count(*)::int as total from payment_intents
          where user_id=${userId} and plan_id is not null and queue_id is null`,
        sql`select previous_country_code, country_code, reason, changed_at from account_billing_country_changes
          where owner_id=${userId} order by changed_at desc, id desc limit 1`,
      ]);
      return {
        user,
        location: location[0] ?? null,
        bankCountry: bank[0] ?? null,
        lastCountryChange: changes[0] ?? null,
        payments,
        total: counts[0].total,
      };
    },
  );

  /** Queue list by status for moderation: who owns it, is it staffed, load. */
  app.get<{
    Querystring: { status?: string; q?: string; limit?: string; offset?: string };
  }>('/api/admin/queues', { preHandler: app.requireAuth }, async (request, reply) => {
    const denied = await denyNonAdmin(request, reply);
    if (denied) return denied;
    const status = request.query.status?.trim() || null;
    if (status && !QUEUE_STATUSES.includes(status as (typeof QUEUE_STATUSES)[number])) {
      return reply.code(400).send({ error: 'invalid_status' });
    }
    const search = request.query.q?.trim() || null;
    const limit = Math.min(Math.max(Number(request.query.limit) || 25, 1), 100);
    const offset = Math.max(Number(request.query.offset) || 0, 0);

    const rows = await sql`
      select q.id, q.name, q.mode, q.status, q.visibility, q.created_at,
        q.city, q.organization_id,
        u.email as owner_email,
        (select count(*)::int from tickets t
          where t.queue_id = q.id
            and t.status in ('waiting', 'called', 'in_progress')) as active_tickets,
        exists (
          select 1 from queue_operators o
          where o.queue_id = q.id and o.status = 'active'
        ) as staffed,
        count(*) over()::int as total_count
      from queues_with_content q
      join auth.users u on u.id = q.owner_id
      where (${status}::text is null or q.status = ${status})
        and (${search}::text is null or q.name ilike '%' || ${search} || '%')
      order by q.created_at desc
      limit ${limit} offset ${offset}`;
    const total = (rows[0] as { total_count?: number } | undefined)?.total_count ?? 0;
    return { queues: rows, total };
  });

  /**
   * Welcome-gift campaigns. Admin-managed definitions for the delayed promo:
   * plan, delay, duration, optional message, enabled. One campaign can be
   * enabled per kind; enabling one disables the previous one atomically.
   */
  app.get('/api/admin/promotions', { preHandler: app.requireAuth }, async (request, reply) => {
    const denied = await denyNonAdmin(request, reply);
    if (denied) return denied;
    const campaigns = await sql<PromoCampaignRow[]>`
      select c.*, plan.name as plan_name,
        (select count(*)::int from subscription_promotions p
          where p.campaign_id = c.id and p.granted_at is not null) as granted_count,
        (select count(*)::int from subscription_promotions p
          where p.campaign_id = c.id and p.granted_at is null and p.cancelled_at is null) as pending_count
      from subscription_promotion_campaigns c
      join subscription_plans plan on plan.id = c.plan_id
      order by c.enabled desc, c.created_at desc`;
    return { campaigns };
  });

  app.post<{ Body: Record<string, unknown> }>(
    '/api/admin/promotions',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const denied = await denyNonAdmin(request, reply);
      if (denied) return denied;
      const body = request.body ?? {};
      const label = promoText(body.label);
      if (!label || label.length > 120) return reply.code(400).send({ error: 'invalid_label' });
      const kind = body.kind;
      if (!PROMO_KINDS.includes(kind as PromoKind)) {
        return reply.code(400).send({ error: 'invalid_kind' });
      }
      const planId = promoText(body.planId);
      if (!planId) return reply.code(400).send({ error: 'invalid_plan' });
      const plans = await sql<{ id: string; kind: string }[]>`
        select id, kind from subscription_plans where id = ${planId}`;
      if (!plans[0] || plans[0].kind !== kind) {
        return reply.code(400).send({ error: 'invalid_plan' });
      }
      const delayDays = Number(body.delayDays ?? 3);
      if (!Number.isInteger(delayDays) || delayDays < 0 || delayDays > 365) {
        return reply.code(400).send({ error: 'invalid_delay' });
      }
      const durationDays = Number(body.durationDays ?? 50);
      if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > PROMO_MAX_DAYS) {
        return reply.code(400).send({ error: 'invalid_duration' });
      }
      const title = promoText(body.title);
      if ((title?.length ?? 0) > 200) return reply.code(400).send({ error: 'invalid_title' });
      const message = promoText(body.body);
      if ((message?.length ?? 0) > 1000) {
        return reply.code(400).send({ error: 'invalid_body' });
      }
      // Accept only a real boolean; a stray "false" string must not enable it.
      const enabled = body.enabled === undefined ? true : body.enabled === true;

      try {
        const campaign = await sql.begin(async (tx) => {
          if (enabled) {
            await tx`
              update subscription_promotion_campaigns set enabled = false, updated_at = now()
              where kind = ${kind as PromoKind} and enabled`;
          }
          const rows = await tx<PromoCampaignRow[]>`
            insert into subscription_promotion_campaigns
              (label, kind, plan_id, delay_days, duration_days, title, body, enabled)
            values
              (${label}, ${kind as PromoKind}, ${planId}, ${delayDays}, ${durationDays},
               ${title}, ${message}, ${enabled})
            returning *`;
          return rows[0];
        });
        return reply.code(201).send({ campaign });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') {
          return reply.code(409).send({ error: 'promotion_active_exists' });
        }
        throw e;
      }
    },
  );

  app.patch<{ Params: { id: string }; Body: Record<string, unknown> }>(
    '/api/admin/promotions/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const denied = await denyNonAdmin(request, reply);
      if (denied) return denied;
      const existingRows = await sql<PromoCampaignRow[]>`
        select * from subscription_promotion_campaigns where id = ${request.params.id}`;
      const existing = existingRows[0];
      if (!existing) return reply.code(404).send({ error: 'not_found' });

      const body = request.body ?? {};
      const label = body.label === undefined ? existing.label : promoText(body.label);
      if (!label || label.length > 120) return reply.code(400).send({ error: 'invalid_label' });
      const kind = body.kind === undefined ? existing.kind : body.kind;
      if (!PROMO_KINDS.includes(kind as PromoKind)) {
        return reply.code(400).send({ error: 'invalid_kind' });
      }
      const planId = body.planId === undefined ? existing.plan_id : promoText(body.planId);
      if (!planId) return reply.code(400).send({ error: 'invalid_plan' });
      const plans = await sql<{ id: string; kind: string }[]>`
        select id, kind from subscription_plans where id = ${planId}`;
      if (!plans[0] || plans[0].kind !== kind) {
        return reply.code(400).send({ error: 'invalid_plan' });
      }
      const delayDays = body.delayDays === undefined ? existing.delay_days : Number(body.delayDays);
      if (!Number.isInteger(delayDays) || delayDays < 0 || delayDays > 365) {
        return reply.code(400).send({ error: 'invalid_delay' });
      }
      const durationDays =
        body.durationDays === undefined ? existing.duration_days : Number(body.durationDays);
      if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > PROMO_MAX_DAYS) {
        return reply.code(400).send({ error: 'invalid_duration' });
      }
      const title = body.title === undefined ? existing.title : promoText(body.title);
      if ((title?.length ?? 0) > 200) return reply.code(400).send({ error: 'invalid_title' });
      const message = body.body === undefined ? existing.body : promoText(body.body);
      if ((message?.length ?? 0) > 1000) {
        return reply.code(400).send({ error: 'invalid_body' });
      }
      const enabled = body.enabled === undefined ? existing.enabled : body.enabled === true;

      try {
        const campaign = await sql.begin(async (tx) => {
          if (enabled) {
            await tx`
              update subscription_promotion_campaigns set enabled = false, updated_at = now()
              where kind = ${kind as PromoKind} and enabled and id <> ${request.params.id}`;
          }
          // A campaign that moves to the other product must not grant the old
          // kind's pending gift; granted gifts still run to their expiry.
          if (kind !== existing.kind) {
            await tx`
              update subscription_promotions set cancelled_at = now(), updated_at = now()
              where campaign_id = ${request.params.id}
                and granted_at is null and cancelled_at is null`;
          }
          const rows = await tx<PromoCampaignRow[]>`
            update subscription_promotion_campaigns set
              label = ${label},
              kind = ${kind as PromoKind},
              plan_id = ${planId},
              delay_days = ${delayDays},
              duration_days = ${durationDays},
              title = ${title},
              body = ${message},
              enabled = ${enabled},
              updated_at = now()
            where id = ${request.params.id}
            returning *`;
          return rows[0];
        });
        return { campaign };
      } catch (e) {
        if ((e as { code?: string }).code === '23505') {
          return reply.code(409).send({ error: 'promotion_active_exists' });
        }
        throw e;
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/admin/promotions/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const denied = await denyNonAdmin(request, reply);
      if (denied) return denied;
      const deleted = await sql`
        delete from subscription_promotion_campaigns where id = ${request.params.id}
        returning id`;
      if (!deleted[0]) return reply.code(404).send({ error: 'not_found' });
      return { success: true };
    },
  );
}
