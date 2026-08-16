import { apiFetch } from '@/lib/api-client';

export type AnalyticsPeriod = '24h' | '7d' | '30d' | '90d' | '1y' | 'all';

export type FreeAnalytics = {
  queues: { total: number; active: number; paused: number; closed: number; byMode: Record<string, number> };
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
      operatorCount: number;
      operators: { id: string; name: string }[];
    }[];
    operators: {
      operatorId: string;
      name: string;
      ticketsHandled: number;
    }[];
  }[];
};

const PERIOD_MS: Record<AnalyticsPeriod, number> = {
  '24h': 86400000,
  '7d': 7 * 86400000,
  '30d': 30 * 86400000,
  '90d': 90 * 86400000,
  '1y': 365 * 86400000,
  all: 0,
};

export function periodToMs(period: AnalyticsPeriod): number | null {
  if (period === 'all') return null;
  return PERIOD_MS[period];
}

export function periodLabel(period: AnalyticsPeriod): string {
  const labels: Record<AnalyticsPeriod, string> = {
    '24h': '24h',
    '7d': '7 days',
    '30d': '30 days',
    '90d': '90 days',
    '1y': '1 year',
    all: 'All time',
  };
  return labels[period];
}

export async function getFreeAnalytics(orgId: string, period: AnalyticsPeriod): Promise<FreeAnalytics> {
  return apiFetch(`/api/orgs/${orgId}/analytics/free?period=${period}`);
}

export async function getPremiumAnalytics(orgId: string, period: AnalyticsPeriod): Promise<PremiumAnalytics> {
  const data = await apiFetch<Omit<PremiumAnalytics, 'periodLabel'>>(
    `/api/orgs/${orgId}/analytics/premium?period=${period}`,
  );
  return { ...data, periodLabel: periodLabel(period) };
}