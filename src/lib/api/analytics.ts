import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';

type TicketStatus = Tables<'tickets'>['status'];

export type AnalyticsPeriod = '24h' | '7d' | '30d' | '90d' | '1y' | 'all';

export function periodToMs(period: AnalyticsPeriod): number | null {
  if (period === 'all') return null;
  const map: Record<AnalyticsPeriod, number> = {
    '24h': 86400000,
    '7d': 7 * 86400000,
    '30d': 30 * 86400000,
    '90d': 90 * 86400000,
    '1y': 365 * 86400000,
    'all': 0,
  };
  return map[period];
}

export function periodLabel(period: AnalyticsPeriod): string {
  if (period === 'all') return 'All time';
  const map: Record<AnalyticsPeriod, string> = {
    '24h': '24h',
    '7d': '7 days',
    '30d': '30 days',
    '90d': '90 days',
    '1y': '1 year',
    'all': 'All',
  };
  return map[period];
}

export type FreeAnalytics = {
  queues: {
    total: number;
    active: number;
    paused: number;
    closed: number;
    byMode: { queue: number; booking: number; attendance: number };
  };
  tickets: {
    total: number;
    waiting: number;
    called: number;
    inProgress: number;
    completed: number;
    cancelled: number;
    noShow: number;
  };
  topQueues: { id: string; name: string; tickets: number }[];
};

export type PremiumAnalytics = {
  period: AnalyticsPeriod;
  periodLabel: string;
  revenue: {
    total: number;
    fees: number;
    netPayout: number;
    paidTickets: number;
  };
  ticketVolume: number;
  trends: {
    daily: { date: string; tickets: number; revenue: number }[];
  };
  categories: { name: string; tickets: number }[];
  globalAssignments: {
    id: string;
    name: string;
    tickets: number;
    operatorCount: number;
    operators: { id: string; name: string }[];
  }[];
  queueDetails: {
    id: string;
    name: string;
    ticketStats: {
      total: number;
      waiting: number;
      called: number;
      inProgress: number;
      completed: number;
      cancelled: number;
      noShow: number;
    };
    performance: {
      completed: number;
      noShow: number;
      completionRate: number;
      noShowRate: number;
    };
    assignments: {
      id: string;
      name: string;
      tickets: number;
      operators: { id: string; name: string }[];
    }[];
    operators: {
      operatorId: string;
      name: string;
      ticketsHandled: number;
    }[];
  }[];
};

function filterByPeriod<T extends { created_at: string }>(rows: T[], period: AnalyticsPeriod): T[] {
  const ms = periodToMs(period);
  if (ms === null) return rows;
  const cutoff = new Date(Date.now() - ms).toISOString();
  return rows.filter((r) => r.created_at >= cutoff);
}

export async function getFreeAnalytics(orgId: string, period: AnalyticsPeriod): Promise<FreeAnalytics> {
  const { data: queues } = await supabase
    .from('queues')
    .select('id, name, status, mode')
    .eq('organization_id', orgId);
  const q = queues ?? [];

  const active = q.filter((r) => r.status === 'active').length;
  const paused = q.filter((r) => r.status === 'paused').length;
  const closed = q.filter((r) => r.status === 'closed').length;
  const byMode = {
    queue: q.filter((r) => r.mode === 'queue').length,
    booking: q.filter((r) => r.mode === 'booking').length,
    attendance: q.filter((r) => r.mode === 'attendance').length,
  };

  if (q.length === 0) {
    return {
      queues: { total: 0, active: 0, paused: 0, closed: 0, byMode },
      tickets: { total: 0, waiting: 0, called: 0, inProgress: 0, completed: 0, cancelled: 0, noShow: 0 },
      topQueues: [],
    };
  }

  const queueIds = q.map((r) => r.id);
  const { data: tickets } = await supabase
    .from('tickets')
    .select('status, queue_id, created_at')
    .in('queue_id', queueIds);
  const t = filterByPeriod(tickets ?? [], period);

  const countStatus = (s: TicketStatus) => t.filter((r) => r.status === s).length;

  const ticketBuckets: Record<string, number> = {};
  for (const row of t) {
    ticketBuckets[row.queue_id] = (ticketBuckets[row.queue_id] ?? 0) + 1;
  }
  const topQueues = q
    .map((r) => ({ id: r.id, name: r.name, tickets: ticketBuckets[r.id] ?? 0 }))
    .sort((a, b) => b.tickets - a.tickets)
    .slice(0, 5);

  return {
    queues: { total: q.length, active, paused, closed, byMode },
    tickets: {
      total: t.length,
      waiting: countStatus('waiting'),
      called: countStatus('called'),
      inProgress: countStatus('in_progress'),
      completed: countStatus('completed'),
      cancelled: countStatus('cancelled'),
      noShow: countStatus('no_show'),
    },
    topQueues,
  };
}

export async function getPremiumAnalytics(orgId: string, period: AnalyticsPeriod): Promise<PremiumAnalytics> {
  const { data: queues } = await supabase
    .from('queues')
    .select('id, name')
    .eq('organization_id', orgId);
  const q = queues ?? [];
  if (q.length === 0) {
    return {
      period,
      periodLabel: periodLabel(period),
      revenue: { total: 0, fees: 0, netPayout: 0, paidTickets: 0 },
      ticketVolume: 0,
      trends: { daily: [] },
      categories: [],
      globalAssignments: [],
      queueDetails: [],
    };
  }

  const queueIds = q.map((r) => r.id);

  const [ticketsRes, catsRes, assignRes, opAssignRes, queueOpRes, profilesRes] = await Promise.all([
    supabase
      .from('tickets')
      .select('status, payment_status, amount_paid, platform_fee, org_payout, created_at, checked_in_at, category_id, queue_id, assignment_id, service_start_time')
      .in('queue_id', queueIds),
    supabase
      .from('categories')
      .select('id, name')
      .in('queue_id', queueIds),
    supabase
      .from('queue_assignments')
      .select('id, name, queue_id, scope, organization_id')
      .or(`queue_id.in.(${queueIds.map((q) => `"${q}"`).join(',')}),and(organization_id.eq.${orgId},scope.eq.org)`),
    supabase
      .from('operator_assignments')
      .select('operator_id, assignment_id')
      .or(`queue_id.in.(${queueIds.map((q) => `"${q}"`).join(',')}),queue_id.is.null`),
    supabase
      .from('queue_operators')
      .select('queue_id, operator_id')
      .in('queue_id', queueIds),
    supabase
      .from('profiles')
      .select('id, first_name, last_name'),
  ]);

  const categories = catsRes.data ?? [];
  const assignments = assignRes.data ?? [];
  const operatorAssignments = opAssignRes.data ?? [];
  const queueOps = queueOpRes.data ?? [];
  const profiles = profilesRes.data ?? [];
  const profileMap = new Map(profiles.map((p) => [p.id, `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || p.id.slice(0, 8)]));

  // Filter tickets by period
  const tickets = filterByPeriod(ticketsRes.data ?? [], period);

  // === Trend chart ===
  const now = Date.now();
  const periodMs = periodToMs(period);
  let dailyMap: Map<string, { tickets: number; revenue: number }>;

  if (period === 'all') {
    dailyMap = new Map();
    for (const r of tickets) {
      const d = r.created_at.slice(0, 7);
      if (!dailyMap.has(d)) dailyMap.set(d, { tickets: 0, revenue: 0 });
      const e = dailyMap.get(d)!;
      e.tickets += 1;
      if (r.payment_status === 'paid') e.revenue += r.amount_paid ?? 0;
    }
  } else if (period === '1y') {
    dailyMap = new Map();
    for (const r of tickets) {
      const d = new Date(r.created_at);
      const weekStart = new Date(d);
      weekStart.setDate(d.getDate() - d.getDay());
      const key = weekStart.toISOString().slice(0, 10);
      if (!dailyMap.has(key)) dailyMap.set(key, { tickets: 0, revenue: 0 });
      const e = dailyMap.get(key)!;
      e.tickets += 1;
      if (r.payment_status === 'paid') e.revenue += r.amount_paid ?? 0;
    }
  } else {
    dailyMap = new Map();
    const rangeDays = periodMs !== null ? periodMs / 86400000 : 30;
    for (let i = 0; i < rangeDays; i++) {
      const d = new Date(now - i * 86400000).toISOString().slice(0, 10);
      dailyMap.set(d, { tickets: 0, revenue: 0 });
    }
    for (const r of tickets) {
      const d = r.created_at.slice(0, 10);
      if (dailyMap.has(d)) {
        const e = dailyMap.get(d)!;
        e.tickets += 1;
        if (r.payment_status === 'paid') e.revenue += r.amount_paid ?? 0;
      }
    }
  }
  const daily = Array.from(dailyMap.entries())
    .map(([date, v]) => ({ date, tickets: v.tickets, revenue: v.revenue }))
    .sort((a, b) => a.date.localeCompare(b.date));

  // === Revenue (period-filtered) ===
  const paid = tickets.filter((r) => r.payment_status === 'paid');
  const totalRevenue = paid.reduce((s, r) => s + (r.amount_paid ?? 0), 0);
  const totalFees = paid.reduce((s, r) => s + (r.platform_fee ?? 0), 0);
  const netPayout = paid.reduce((s, r) => s + (r.org_payout ?? 0), 0);

  // === Categories ===
  const catMap = new Map<string, { name: string; tickets: number }>();
  for (const c of categories) {
    catMap.set(c.id, { name: c.name, tickets: 0 });
  }
  for (const r of tickets) {
    if (r.category_id) {
      const entry = catMap.get(r.category_id);
      if (entry) entry.tickets += 1;
    }
  }
  const categoryStats = Array.from(catMap.values())
    .sort((a, b) => b.tickets - a.tickets);

  // === Per-queue breakdown ===
  const globalAsgns = assignments.filter((a) => a.scope === 'org');
  const localAsgns = assignments.filter((a) => a.scope === 'queue');

  const opAssignmentMap = new Map<string, Set<string>>();
  for (const oa of operatorAssignments) {
    if (!opAssignmentMap.has(oa.assignment_id)) opAssignmentMap.set(oa.assignment_id, new Set());
    opAssignmentMap.get(oa.assignment_id)!.add(oa.operator_id);
  }

  const ticketCountByAssignment: Record<string, number> = {};
  for (const r of tickets) {
    if (r.assignment_id) {
      ticketCountByAssignment[r.assignment_id] = (ticketCountByAssignment[r.assignment_id] ?? 0) + 1;
    }
  }

  const globalAssignmentStats = globalAsgns.map((a) => {
    const opIds = [...(opAssignmentMap.get(a.id) ?? [])];
    return {
      id: a.id,
      name: a.name,
      tickets: ticketCountByAssignment[a.id] ?? 0,
      operatorCount: opIds.length,
      operators: opIds.map((oid) => ({ id: oid, name: profileMap.get(oid) ?? 'Unknown' })),
    };
  }).sort((a, b) => b.tickets - a.tickets);

  const queueDetails = q.map((queue) => {
    const qTickets = tickets.filter((r) => r.queue_id === queue.id);
    const qLocalAsgns = localAsgns.filter((a) => a.queue_id === queue.id);

    const countStatus = (s: TicketStatus) => qTickets.filter((r) => r.status === s).length;

    const completedCount = qTickets.filter((r) => r.status === 'completed').length;
    const noShowCount = qTickets.filter((r) => r.status === 'no_show').length;
    const total = qTickets.length;

    const asgnStats = qLocalAsgns.map((a) => {
      const opIds = [...(opAssignmentMap.get(a.id) ?? [])];
      return {
        id: a.id,
        name: a.name,
        tickets: ticketCountByAssignment[a.id] ?? 0,
        operators: opIds.map((oid) => ({ id: oid, name: profileMap.get(oid) ?? 'Unknown' })),
      };
    }).sort((a, b) => b.tickets - a.tickets);

    const queueOpIds = new Set(queueOps.filter((qo) => qo.queue_id === queue.id).map((qo) => qo.operator_id));
    const opStats = [...queueOpIds].map((opId) => {
      const opAsgnIds = [...(opAssignmentMap.entries() ?? [])]
        .filter(([, set]) => set.has(opId))
        .map(([asgnId]) => asgnId);
      const localOpAsgnIds = opAsgnIds.filter((asgnId) => qLocalAsgns.some((a) => a.id === asgnId));
      let ticketsHandled = 0;
      for (const asgnId of localOpAsgnIds) {
        ticketsHandled += ticketCountByAssignment[asgnId] ?? 0;
      }
      return {
        operatorId: opId,
        name: profileMap.get(opId) ?? 'Unknown',
        ticketsHandled,
      };
    }).sort((a, b) => b.ticketsHandled - a.ticketsHandled);

    return {
      id: queue.id,
      name: queue.name,
      ticketStats: {
        total,
        waiting: countStatus('waiting'),
        called: countStatus('called'),
        inProgress: countStatus('in_progress'),
        completed: completedCount,
        cancelled: countStatus('cancelled'),
        noShow: noShowCount,
      },
      performance: {
        completed: completedCount,
        noShow: noShowCount,
        completionRate: total > 0 ? Math.round((completedCount / total) * 100) : 0,
        noShowRate: total > 0 ? Math.round((noShowCount / total) * 100) : 0,
      },
      assignments: asgnStats,
      operators: opStats,
    };
  });

  return {
    period,
    periodLabel: periodLabel(period),
    revenue: { total: totalRevenue, fees: totalFees, netPayout, paidTickets: paid.length },
    ticketVolume: tickets.length,
    trends: { daily },
    categories: categoryStats,
    globalAssignments: globalAssignmentStats,
    queueDetails,
  };
}
