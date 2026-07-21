import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';

export type AnalyticsSnapshot = Tables<'analytics_snapshots'>;

export type QueueAnalytics = {
  completedToday: number;
  avgWaitMinutes: number | null;
  maxWaitMinutes: number | null;
  minWaitMinutes: number | null;
  lastSnapshot: AnalyticsSnapshot | null;
};

export async function getQueueAnalytics(queueId: string): Promise<QueueAnalytics> {
  const { data: latest } = await supabase
    .from('analytics_snapshots')
    .select('*')
    .eq('queue_id', queueId)
    .order('recorded_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!latest) {
    return {
      completedToday: 0,
      avgWaitMinutes: null,
      maxWaitMinutes: null,
      minWaitMinutes: null,
      lastSnapshot: null,
    };
  }

  return {
    completedToday: latest.completed_count,
    avgWaitMinutes: latest.avg_wait_seconds ? Math.round(latest.avg_wait_seconds / 60) : null,
    maxWaitMinutes: latest.max_wait_seconds ? Math.round(latest.max_wait_seconds / 60) : null,
    minWaitMinutes: latest.min_wait_seconds ? Math.round(latest.min_wait_seconds / 60) : null,
    lastSnapshot: latest,
  };
}

export async function getOperatorEfficiency(
  queueId: string,
  operatorId: string,
): Promise<{ ticketsServed: number; avgServiceMinutes: number | null }> {
  const { data: tickets } = await supabase
    .from('tickets')
    .select('service_start_time, completion_time')
    .eq('queue_id', queueId)
    .eq('status', 'completed')
    .not('service_start_time', 'is', null)
    .not('completion_time', 'is', null)
    .limit(100);

  if (!tickets || tickets.length === 0) {
    return { ticketsServed: 0, avgServiceMinutes: null };
  }

  const durations = tickets
    .map((t) => (new Date(t.completion_time!).getTime() - new Date(t.service_start_time!).getTime()) / 60000)
    .filter((d) => d > 0 && d < 240);

  return {
    ticketsServed: tickets.length,
    avgServiceMinutes: durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : null,
  };
}
