import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { sql } from '../db';
import { isAdmin } from '../lib/orgs';

/**
 * Platform operations console (metrics, billing, moderation, health signals).
 * Admin-only (`profiles.is_admin`) — the org-review surface stays
 * `is_admin || is_reviewer`, but these are platform-wide reads.
 *
 * Everything is read-only aggregation over existing tables: no migrations, no
 * writes, no background jobs.
 */

const QUEUE_STATUSES = ['active', 'paused', 'closed'] as const;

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
              where status = 'pending' and created_at < now() - interval '1 hour') as stuck_payments,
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
      where (${search}::text is null
        or u.email ilike '%' || ${search} || '%'
        or p.first_name ilike '%' || ${search} || '%'
        or p.last_name ilike '%' || ${search} || '%')
      order by u.created_at desc
      limit ${limit} offset ${offset}`;
    const total = (rows[0] as { total_count?: number } | undefined)?.total_count ?? 0;
    return { users: rows, total };
  });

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
}
