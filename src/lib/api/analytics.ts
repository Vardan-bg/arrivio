import { apiFetch } from '@/lib/api-client';

export type AnalyticsPeriod = '24h' | '7d' | '30d' | '90d' | '1y' | 'all';

export type FreeAnalytics = {
  queues: {
    total: number;
    active: number;
    paused: number;
    closed: number;
    byMode: Record<string, number>;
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

export type AttendanceAnalytics = {
  occurrences: number;
  confirmed: number;
  attended: number;
  notAttended: number;
  showUpRate: number;
  waitlist: {
    promoted: number;
    stillWaiting: number;
    recoveryRate: number;
    attendedAfterPromotion: number;
  };
  arrival: {
    averageOffsetMinutes: number | null;
    early: number;
    onTime: number;
    late: number;
    buckets: {
      key:
        | 'earlyOver30'
        | 'early15To30'
        | 'onTime'
        | 'late15To30'
        | 'late30To60'
        | 'lateOver60';
      count: number;
    }[];
  };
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
  attendance: AttendanceAnalytics;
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
      ticketsHandled: number | null;
    }[];
  }[];
};

/**
 * Report scope. Organization reports keep the org page's view; the account
 * report (G6) covers every queue the account owns, including direct-link
 * queues with no organization.
 */
export type AnalyticsScope = { kind: 'org'; id: string } | { kind: 'account' };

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

/** Rates arrive as 0..1 ratios; the UI shows whole percentages. */
export function ratePercent(rate: number): number {
  return Math.round(rate * 100);
}

/** One place for the report URL, so the screen cannot drift from the routes. */
export function analyticsPath(
  scope: AnalyticsScope,
  tier: 'free' | 'premium',
  period: AnalyticsPeriod,
): string {
  const base =
    scope.kind === 'account' ? '/api/account/analytics' : `/api/orgs/${scope.id}/analytics`;
  return `${base}/${tier}?period=${period}`;
}

export async function getFreeAnalytics(
  orgId: string,
  period: AnalyticsPeriod,
): Promise<FreeAnalytics> {
  return apiFetch(analyticsPath({ kind: 'org', id: orgId }, 'free', period));
}

export async function getPremiumAnalytics(
  orgId: string,
  period: AnalyticsPeriod,
): Promise<PremiumAnalytics> {
  const data = await apiFetch<Omit<PremiumAnalytics, 'periodLabel'>>(
    analyticsPath({ kind: 'org', id: orgId }, 'premium', period),
  );
  return { ...data, periodLabel: periodLabel(period) };
}

export async function getAccountFreeAnalytics(period: AnalyticsPeriod): Promise<FreeAnalytics> {
  return apiFetch(analyticsPath({ kind: 'account' }, 'free', period));
}

export async function getAccountPremiumAnalytics(
  period: AnalyticsPeriod,
): Promise<PremiumAnalytics> {
  const data = await apiFetch<Omit<PremiumAnalytics, 'periodLabel'>>(
    analyticsPath({ kind: 'account' }, 'premium', period),
  );
  return { ...data, periodLabel: periodLabel(period) };
}
