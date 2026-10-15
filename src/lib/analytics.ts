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
