import type { FastifyInstance } from 'fastify';
import { sql } from '../db';
import { getOrgRole } from '../lib/orgs';
import { hasFeature } from '../lib/entitlements';
import {
  emptyAttendanceAnalytics,
  summarizeAttendanceAnalytics,
  type AttendanceAnalytics,
  type AttendanceMetricRow,
} from '../lib/attendance-analytics';

export type AnalyticsPeriod = '24h' | '7d' | '30d' | '90d' | '1y' | 'all';

const PERIODS: readonly AnalyticsPeriod[] = ['24h', '7d', '30d', '90d', '1y', 'all'];

const PERIOD_MS: Record<AnalyticsPeriod, number> = {
  '24h': 86400000,
  '7d': 7 * 86400000,
  '30d': 30 * 86400000,
  '90d': 90 * 86400000,
  '1y': 365 * 86400000,
  all: 0,
};

type QueueSummary = {
  id: string;
  name: string;
  status: string;
  mode: string;
  organization_id: string | null;
};

type TicketStats = {
  total: number;
  waiting: number;
  called: number;
  inProgress: number;
  completed: number;
  cancelled: number;
  noShow: number;
};

type FreeAnalytics = {
  queues: {
    total: number;
    active: number;
    paused: number;
    closed: number;
    byMode: Record<string, number>;
  };
  tickets: TicketStats;
  topQueues: { id: string; name: string; tickets: number }[];
};

type AssignmentStat = {
  id: string;
  name: string;
  tickets: number;
  operatorCount: number;
  operators: { id: string; name: string }[];
};

type PremiumAnalytics = {
  period: AnalyticsPeriod;
  revenue: { total: number; fees: number; netPayout: number; paidTickets: number };
  ticketVolume: number;
  trends: { daily: { date: string; tickets: number; revenue: number }[] };
  globalAssignments: AssignmentStat[];
  attendance: AttendanceAnalytics;
  queueDetails: {
    id: string;
    name: string;
    ticketStats: TicketStats;
    performance: { completed: number; noShow: number; completionRate: number; noShowRate: number };
    assignments: AssignmentStat[];
    operators: { operatorId: string; name: string; ticketsHandled: number | null }[];
  }[];
};

const EMPTY_TICKETS: TicketStats = {
  total: 0,
  waiting: 0,
  called: 0,
  inProgress: 0,
  completed: 0,
  cancelled: 0,
  noShow: 0,
};

const STATUS_FIELD: Record<string, keyof Omit<TicketStats, 'total'>> = {
  waiting: 'waiting',
  called: 'called',
  in_progress: 'inProgress',
  completed: 'completed',
  cancelled: 'cancelled',
  no_show: 'noShow',
};

function countStats(rows: { status: string }[]): Omit<TicketStats, 'total'> {
  const stats: Omit<TicketStats, 'total'> = {
    waiting: 0,
    called: 0,
    inProgress: 0,
    completed: 0,
    cancelled: 0,
    noShow: 0,
  };
  for (const r of rows) {
    const field = STATUS_FIELD[r.status];
    if (field) stats[field] += 1;
  }
  return stats;
}

function parsePeriod(value: unknown): AnalyticsPeriod | null {
  return PERIODS.includes(value as AnalyticsPeriod) ? (value as AnalyticsPeriod) : null;
}

function cutoffFor(period: AnalyticsPeriod): string | null {
  return PERIOD_MS[period] ? new Date(Date.now() - PERIOD_MS[period]).toISOString() : null;
}

/**
 * Free report for any set of queues. The account view passes every queue the
 * account owns (organization and direct-link), the organization view passes
 * only that organization's queues.
 */
async function freeReport(queues: QueueSummary[], cutoff: string | null): Promise<FreeAnalytics> {
  if (queues.length === 0) {
    return {
      queues: {
        total: 0,
        active: 0,
        paused: 0,
        closed: 0,
        byMode: { queue: 0, booking: 0, attendance: 0 },
      },
      tickets: EMPTY_TICKETS,
      topQueues: [],
    };
  }
  const queueIds = queues.map((q) => q.id);
  const rows = cutoff
    ? await sql<{ status: string; queue_id: string; created_at: string }[]>`
        select status, queue_id, created_at from tickets
        where queue_id = any(${queueIds}) and created_at >= ${cutoff}`
    : await sql<{ status: string; queue_id: string; created_at: string }[]>`
        select status, queue_id, created_at from tickets
        where queue_id = any(${queueIds})`;

  const active = queues.filter((q) => q.status === 'active').length;
  const paused = queues.filter((q) => q.status === 'paused').length;
  const closed = queues.filter((q) => q.status === 'closed').length;
  const byMode: Record<string, number> = { queue: 0, booking: 0, attendance: 0 };
  for (const q of queues) byMode[q.mode] = (byMode[q.mode] ?? 0) + 1;

  const buckets: Record<string, number> = {};
  for (const r of rows) buckets[r.queue_id] = (buckets[r.queue_id] ?? 0) + 1;
  const topQueues = queues
    .map((q) => ({ id: q.id, name: q.name, tickets: buckets[q.id] ?? 0 }))
    .sort((a, b) => b.tickets - a.tickets)
    .slice(0, 5);

  return {
    queues: { total: queues.length, active, paused, closed, byMode },
    tickets: { ...EMPTY_TICKETS, total: rows.length, ...countStats(rows) },
    topQueues,
  };
}

async function attendanceReport(
  queueIds: string[],
  cutoff: string | null,
): Promise<AttendanceAnalytics> {
  const occurrences = await sql<{ id: string }[]>`
    select id from attendance_occurrences
    where queue_id = any(${queueIds}) and status <> 'cancelled' and ends_at <= now()
      and (${cutoff}::timestamptz is null or ends_at >= ${cutoff})`;
  if (!occurrences.length) return emptyAttendanceAnalytics();
  const occurrenceIds = occurrences.map((occurrence) => occurrence.id);
  const rows = await sql<AttendanceMetricRow[]>`
    select r.rsvp_status, r.attendance_status, r.checked_in_at, o.starts_at,
      exists (
        select 1 from notifications n
        where n.attendance_registration_id = r.id and n.type = 'waitlist_promoted'
      ) as was_promoted
    from attendance_registrations r
    join attendance_occurrences o on o.id = r.occurrence_id
    where r.occurrence_id = any(${occurrenceIds})`;
  return summarizeAttendanceAnalytics(rows, occurrences.length);
}

/**
 * Premium report. `orgIds` is used only for organization-scoped global
 * assignments; ticket/operator volume is scoped by the authorized `queues`
 * list, so a direct-link queue (no organization) is reported the same way.
 */
async function premiumReport(
  queues: QueueSummary[],
  orgIds: string[],
  cutoff: string | null,
  period: AnalyticsPeriod,
): Promise<Omit<PremiumAnalytics, 'period'>> {
  if (queues.length === 0) {
    return {
      revenue: { total: 0, fees: 0, netPayout: 0, paidTickets: 0 },
      ticketVolume: 0,
      trends: { daily: [] },
      globalAssignments: [],
      attendance: emptyAttendanceAnalytics(),
      queueDetails: [],
    };
  }
  const queueIds = queues.map((q) => q.id);
  const attendance = await attendanceReport(queueIds, cutoff);

  const ticketRows = cutoff
    ? await sql`
        select status, payment_status, amount_paid, platform_fee, org_payout, created_at, assignment_id, queue_id
        from tickets where queue_id = any(${queueIds}) and created_at >= ${cutoff}`
    : await sql`
        select status, payment_status, amount_paid, platform_fee, org_payout, created_at, assignment_id, queue_id
        from tickets where queue_id = any(${queueIds})`;

  const tickets = (ticketRows as Record<string, unknown>[]).map((r) => ({
    status: String(r.status),
    payment_status: String(r.payment_status ?? ''),
    amount_paid: Number(r.amount_paid ?? 0),
    platform_fee: Number(r.platform_fee ?? 0),
    org_payout: Number(r.org_payout ?? 0),
    created_at: new Date(r.created_at as string),
    assignment_id: (r.assignment_id as string) ?? null,
    queue_id: r.queue_id as string,
  }));

  const assignments = orgIds.length
    ? await sql<{ id: string; name: string; scope: string; queue_id: string | null }[]>`
        select id, name, scope, queue_id from queue_assignments
        where queue_id = any(${queueIds}) or (organization_id = any(${orgIds}) and scope = 'org')`
    : await sql<{ id: string; name: string; scope: string; queue_id: string | null }[]>`
        select id, name, scope, queue_id from queue_assignments
        where queue_id = any(${queueIds})`;

  const asnIds = assignments.map((a) => a.id);
  const opAssignments = asnIds.length
    ? await sql<{ operator_id: string; assignment_id: string }[]>`
        select operator_id, assignment_id from operator_assignments where assignment_id = any(${asnIds})`
    : [];
  const queueOps = await sql<{ queue_id: string; operator_id: string }[]>`
    select queue_id, operator_id from queue_operators where queue_id = any(${queueIds})`;

  // Keep the report's existing ticket-creation cohort. Allocation cannot prove
  // service: count distinct measured participation, including earlier handovers.
  // The cutoff is a nullable bound — one query serves both report windows.
  // Session rows are scoped by queue (not org): a direct-link queue has no org.
  const participation = await sql<{ queue_id: string; operator_id: string; count: number }[]>`
    select s.queue_id,s.operator_id,count(distinct s.ticket_id)::int count
    from operations_service_sessions s join tickets t on t.id=s.ticket_id and t.queue_id=s.queue_id
    where t.queue_id=any(${queueIds})
    and (${cutoff}::timestamptz is null or t.created_at>=${cutoff})
    and t.status='completed' and s.operator_id is not null and s.ended_at>s.started_at
    and s.started_at<t.completion_time
    group by s.queue_id,s.operator_id`;
  const participationByQueue = new Map<string, Map<string, number>>();
  for (const row of participation) {
    if (!participationByQueue.has(row.queue_id)) participationByQueue.set(row.queue_id, new Map());
    participationByQueue.get(row.queue_id)!.set(row.operator_id, row.count);
  }

  const profileIds = [
    ...new Set([
      ...opAssignments.map((o) => o.operator_id),
      ...queueOps.map((o) => o.operator_id),
      ...participation.map((o) => o.operator_id),
    ]),
  ];
  const profiles = profileIds.length
    ? await sql<{ id: string; first_name: string | null; last_name: string | null }[]>`
        select id, first_name, last_name from profiles where id = any(${profileIds})`
    : [];
  const profileMap = new Map(
    profiles.map((p) => [
      p.id,
      `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || p.id.slice(0, 8),
    ]),
  );

  const paid = tickets.filter((t) => t.payment_status === 'paid');
  const revenue = {
    total: paid.reduce((s, r) => s + r.amount_paid, 0),
    fees: paid.reduce((s, r) => s + r.platform_fee, 0),
    netPayout: paid.reduce((s, r) => s + r.org_payout, 0),
    paidTickets: paid.length,
  };

  let daily: { date: string; tickets: number; revenue: number }[];
  if (period === 'all') {
    const map = new Map<string, { tickets: number; revenue: number }>();
    for (const r of tickets) {
      const d = r.created_at.toISOString().slice(0, 7);
      const e = map.get(d) ?? { tickets: 0, revenue: 0 };
      e.tickets += 1;
      if (r.payment_status === 'paid') e.revenue += r.amount_paid;
      map.set(d, e);
    }
    daily = [...map.entries()].map(([date, v]) => ({
      date,
      tickets: v.tickets,
      revenue: v.revenue,
    }));
  } else if (period === '1y') {
    const map = new Map<string, { tickets: number; revenue: number }>();
    for (const r of tickets) {
      const d = r.created_at;
      const weekStart = new Date(d);
      weekStart.setDate(d.getDate() - d.getDay());
      const key = weekStart.toISOString().slice(0, 10);
      const e = map.get(key) ?? { tickets: 0, revenue: 0 };
      e.tickets += 1;
      if (r.payment_status === 'paid') e.revenue += r.amount_paid;
      map.set(key, e);
    }
    daily = [...map.entries()].map(([date, v]) => ({
      date,
      tickets: v.tickets,
      revenue: v.revenue,
    }));
  } else {
    const rangeDays = PERIOD_MS[period] / 86400000;
    const map = new Map<string, { tickets: number; revenue: number }>();
    for (let i = 0; i < rangeDays; i++) {
      map.set(new Date(Date.now() - i * 86400000).toISOString().slice(0, 10), {
        tickets: 0,
        revenue: 0,
      });
    }
    for (const r of tickets) {
      const d = r.created_at.toISOString().slice(0, 10);
      const e = map.get(d);
      if (e) {
        e.tickets += 1;
        if (r.payment_status === 'paid') e.revenue += r.amount_paid;
      }
    }
    daily = [...map.entries()].map(([date, v]) => ({
      date,
      tickets: v.tickets,
      revenue: v.revenue,
    }));
  }
  daily.sort((a, b) => a.date.localeCompare(b.date));

  const globalAsgns = assignments.filter((a) => a.scope === 'org');
  const localAsgns = assignments.filter((a) => a.scope === 'queue');
  const opAssignmentMap = new Map<string, Set<string>>();
  for (const oa of opAssignments) {
    if (!opAssignmentMap.has(oa.assignment_id)) opAssignmentMap.set(oa.assignment_id, new Set());
    opAssignmentMap.get(oa.assignment_id)!.add(oa.operator_id);
  }
  const ticketCountByAssignment: Record<string, number> = {};
  for (const r of tickets) {
    if (r.assignment_id)
      ticketCountByAssignment[r.assignment_id] =
        (ticketCountByAssignment[r.assignment_id] ?? 0) + 1;
  }
  const buildStat = (a: { id: string; name: string }): AssignmentStat => {
    const opIds = [...(opAssignmentMap.get(a.id) ?? [])];
    return {
      id: a.id,
      name: a.name,
      tickets: ticketCountByAssignment[a.id] ?? 0,
      operatorCount: opIds.length,
      operators: opIds.map((oid) => ({ id: oid, name: profileMap.get(oid) ?? 'Unknown' })),
    };
  };
  const globalAssignmentStats = globalAsgns.map(buildStat).sort((a, b) => b.tickets - a.tickets);

  const queueDetails = queues.map((queue) => {
    const qTickets = tickets.filter((r) => r.queue_id === queue.id);
    const qLocalAsgns = localAsgns.filter((a) => a.queue_id === queue.id);
    const countStatus = (s: string) => qTickets.filter((r) => r.status === s).length;
    const completed = countStatus('completed');
    const noShow = countStatus('no_show');
    const total = qTickets.length;
    const asgnStats = qLocalAsgns.map(buildStat).sort((a, b) => b.tickets - a.tickets);
    const recorded = participationByQueue.get(queue.id);
    const queueOpIds = new Set([
      ...queueOps.filter((qo) => qo.queue_id === queue.id).map((qo) => qo.operator_id),
      ...(recorded?.keys() ?? []),
    ]);
    const opStats = [...queueOpIds]
      .map((opId) => {
        const ticketsHandled = recorded?.get(opId) ?? null;
        return { operatorId: opId, name: profileMap.get(opId) ?? 'Unknown', ticketsHandled };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      id: queue.id,
      name: queue.name,
      ticketStats: { ...EMPTY_TICKETS, total, ...countStats(qTickets) },
      performance: {
        completed,
        noShow,
        completionRate: total ? completed / total : 0,
        noShowRate: total ? noShow / total : 0,
      },
      assignments: asgnStats,
      operators: opStats,
    };
  });

  return {
    revenue,
    ticketVolume: tickets.length,
    trends: { daily },
    globalAssignments: globalAssignmentStats,
    attendance,
    queueDetails,
  };
}

async function orgQueues(orgId: string): Promise<QueueSummary[]> {
  return sql<QueueSummary[]>`
    select id, name, status, mode, organization_id
    from queues_with_content where organization_id = ${orgId}`;
}

async function accountQueues(userId: string): Promise<QueueSummary[]> {
  return sql<QueueSummary[]>`
    select id, name, status, mode, organization_id
    from queues_with_content where owner_id = ${userId}`;
}

function orgIdsOf(queues: QueueSummary[]): string[] {
  return [...new Set(queues.map((q) => q.organization_id).filter((id): id is string => !!id))];
}

/**
 * Organizations the account actually owns. Account reports use this instead of
 * deriving org ids from the queue rows, so stale cross-org data can never pull
 * another organization's global assignment list into the report.
 */
async function ownedOrgIds(userId: string): Promise<string[]> {
  const rows = await sql<{ id: string }[]>`
    select id from organizations where owner_id = ${userId}`;
  return rows.map((row) => row.id);
}

export async function analyticsRoutes(app: FastifyInstance) {
  /**
   * Organization reports. Queue analytics is ticket-flow analytics; the
   * organization view is the subset of the account's queues attached to it.
   */
  app.get<{ Params: { orgId: string }; Querystring: { period?: AnalyticsPeriod } }>(
    '/api/orgs/:orgId/analytics/free',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { orgId } = request.params;
      if ((await getOrgRole(orgId, request.userId)) !== 'owner') {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const period = parsePeriod(request.query.period ?? '30d');
      if (!period) return reply.code(400).send({ error: 'invalid_period' });
      return freeReport(await orgQueues(orgId), cutoffFor(period));
    },
  );

  app.get<{ Params: { orgId: string }; Querystring: { period?: AnalyticsPeriod } }>(
    '/api/orgs/:orgId/analytics/premium',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { orgId } = request.params;
      if ((await getOrgRole(orgId, request.userId)) !== 'owner') {
        return reply.code(403).send({ error: 'forbidden' });
      }
      if (!(await hasFeature(request.userId, 'owner', 'analytics_premium'))) {
        return reply.code(402).send({ error: 'premium_required' });
      }
      const period = parsePeriod(request.query.period ?? '30d');
      if (!period) return reply.code(400).send({ error: 'invalid_period' });
      const queues = await orgQueues(orgId);
      return {
        period,
        ...(await premiumReport(queues, orgIdsOf(queues), cutoffFor(period), period)),
      };
    },
  );

  /**
   * Account reports (G6). Personal queues have no organization, so the report
   * scope is the account that owns the queues — the same account whose
   * subscription unlocks premium analytics. Includes organization queues too,
   * because one account can own both.
   */
  app.get<{ Querystring: { period?: AnalyticsPeriod } }>(
    '/api/account/analytics/free',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const period = parsePeriod(request.query.period ?? '30d');
      if (!period) return reply.code(400).send({ error: 'invalid_period' });
      return freeReport(await accountQueues(request.userId), cutoffFor(period));
    },
  );

  app.get<{ Querystring: { period?: AnalyticsPeriod } }>(
    '/api/account/analytics/premium',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await hasFeature(request.userId, 'owner', 'analytics_premium'))) {
        return reply.code(402).send({ error: 'premium_required' });
      }
      const period = parsePeriod(request.query.period ?? '30d');
      if (!period) return reply.code(400).send({ error: 'invalid_period' });
      const queues = await accountQueues(request.userId);
      return {
        period,
        ...(await premiumReport(
          queues,
          await ownedOrgIds(request.userId),
          cutoffFor(period),
          period,
        )),
      };
    },
  );
}
