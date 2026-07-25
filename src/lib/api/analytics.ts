import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';

type TicketStatus = Tables<'tickets'>['status'];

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
  revenue: {
    total: number;
    fees: number;
    netPayout: number;
    paidTickets: number;
  };
  trends: {
    daily: { date: string; tickets: number; revenue: number }[];
    last7: { amount: number; tickets: number };
    last30: { amount: number; tickets: number };
  };
  operations: {
    checkInRate: number | null;
    completedWithCheckIn: number;
    completedTotal: number;
  };
  categories: { name: string; tickets: number }[];
};

export async function getFreeAnalytics(orgId: string): Promise<FreeAnalytics> {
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
    .select('status, queue_id')
    .in('queue_id', queueIds);
  const t = tickets ?? [];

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

export async function getPremiumAnalytics(orgId: string): Promise<PremiumAnalytics> {
  const { data: queues } = await supabase
    .from('queues')
    .select('id')
    .eq('organization_id', orgId);
  const q = queues ?? [];
  if (q.length === 0) {
    return {
      revenue: { total: 0, fees: 0, netPayout: 0, paidTickets: 0 },
      trends: { daily: [], last7: { amount: 0, tickets: 0 }, last30: { amount: 0, tickets: 0 } },
      operations: { checkInRate: null, completedWithCheckIn: 0, completedTotal: 0 },
      categories: [],
    };
  }

  const queueIds = q.map((r) => r.id);

  const [ticketsRes, catsRes] = await Promise.all([
    supabase
      .from('tickets')
      .select('status, payment_status, amount_paid, platform_fee, org_payout, created_at, checked_in_at, category_id, queue_id')
      .in('queue_id', queueIds),
    supabase
      .from('categories')
      .select('id, name')
      .in('queue_id', queueIds),
  ]);

  const tickets = ticketsRes.data ?? [];
  const categories = catsRes.data ?? [];

  // Financial
  const paid = tickets.filter((r) => r.payment_status === 'paid');
  const totalRevenue = paid.reduce((s, r) => s + (r.amount_paid ?? 0), 0);
  const totalFees = paid.reduce((s, r) => s + (r.platform_fee ?? 0), 0);
  const netPayout = paid.reduce((s, r) => s + (r.org_payout ?? 0), 0);

  // Trends (daily for last 30 days)
  const now = Date.now();
  const day30 = new Date(now - 30 * 86400000).toISOString();
  const recentPaid = tickets.filter((r) => r.created_at >= day30 && r.payment_status === 'paid');
  const dailyMap = new Map<string, { tickets: number; revenue: number }>();
  for (let i = 0; i < 30; i++) {
    const d = new Date(now - i * 86400000).toISOString().slice(0, 10);
    dailyMap.set(d, { tickets: 0, revenue: 0 });
  }
  for (const r of recentPaid) {
    const d = r.created_at.slice(0, 10);
    const entry = dailyMap.get(d);
    if (entry) {
      entry.tickets += 1;
      entry.revenue += r.amount_paid ?? 0;
    }
  }
  const daily = Array.from(dailyMap.entries())
    .map(([date, v]) => ({ date, tickets: v.tickets, revenue: v.revenue }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const day7 = new Date(now - 7 * 86400000).toISOString();
  const last7 = paid.filter((r) => r.created_at >= day7);
  const last30Paid = paid.filter((r) => r.created_at >= day30);
  const last7Revenue = last7.reduce((s, r) => s + (r.amount_paid ?? 0), 0);
  const last30Revenue = last30Paid.reduce((s, r) => s + (r.amount_paid ?? 0), 0);

  // Operations
  const completed = tickets.filter((r) => r.status === 'completed');
  const completedWithCheckIn = completed.filter((r) => r.checked_in_at !== null).length;
  const checkInRate = completed.length > 0 ? completedWithCheckIn / completed.length : null;

  // Categories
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

  return {
    revenue: { total: totalRevenue, fees: totalFees, netPayout, paidTickets: paid.length },
    trends: {
      daily,
      last7: { amount: last7Revenue, tickets: last7.length },
      last30: { amount: last30Revenue, tickets: last30Paid.length },
    },
    operations: { checkInRate, completedWithCheckIn, completedTotal: completed.length },
    categories: categoryStats,
  };
}
