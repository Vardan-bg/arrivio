import { supabase } from '@/lib/supabase';
import { getAuthUserId } from '@/lib/token-store';
import type { Tables, TablesInsert } from '@/types/database';

type Queue = Tables<'queues'>;

export async function createQueue(queue: TablesInsert<'queues'>): Promise<Queue | null> {
  const { data } = await supabase
    .from('queues')
    .insert(queue)
    .select()
    .single();
  return data;
}

export async function getQueueById(id: string): Promise<Queue | null> {
  const { data } = await supabase
    .from('queues')
    .select('*, organization:organizations(name)')
    .eq('id', id)
    .maybeSingle();
  return data;
}

export async function getMyQueues(ownerId: string): Promise<Queue[]> {
  const { data } = await supabase
    .from('queues')
    .select('*')
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: false });
  return data ?? [];
}

export async function getOrganizationQueues(orgId: string): Promise<Queue[]> {
  const { data } = await supabase
    .from('queues')
    .select('*, organization:organizations(name)')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false });
  return data ?? [];
}

export async function updateQueue(id: string, updates: Partial<TablesInsert<'queues'>>): Promise<Queue | null> {
  const { data } = await supabase
    .from('queues')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  return data;
}

export async function getActiveQueues(): Promise<Queue[]> {
  const { data } = await supabase
    .from('queues')
    .select('*, organization:organizations!inner(name, status)')
    .eq('status', 'active')
    .eq('visibility', 'listed')
    .eq('organization.status', 'confirmed')
    .order('created_at', { ascending: false });
  return (data ?? []).map(({ organization: _organization, ...queue }) => queue as Queue);
}

export async function getMyOperatorQueues(): Promise<(Queue & { organization: { name: string } | null })[]> {
  const operatorId = await getAuthUserId();
  if (!operatorId) return [];
  const { data: ops } = await supabase
    .from('queue_operators')
    .select('queue_id')
    .eq('operator_id', operatorId)
    .eq('status', 'active');
  if (!ops || ops.length === 0) return [];
  const queueIds = ops.map((o) => o.queue_id);
  const { data } = await supabase
    .from('queues')
    .select('*, organization:organizations(name)')
    .in('id', queueIds)
    .eq('status', 'active')
    .order('created_at', { ascending: false });
  return data ?? [];
}

export type QueueLiveCounts = {
  waiting: number;
  called: number;
  inProgress: number;
};

export async function getQueuesLiveCounts(queueIds: string[]): Promise<Record<string, QueueLiveCounts>> {
  if (queueIds.length === 0) return {};
  const { data } = await supabase
    .from('tickets')
    .select('queue_id,status')
    .in('queue_id', queueIds)
    .in('status', ['waiting', 'called', 'in_progress']);
  const counts: Record<string, QueueLiveCounts> = {};
  for (const row of data ?? []) {
    const entry = counts[row.queue_id] ?? (counts[row.queue_id] = { waiting: 0, called: 0, inProgress: 0 });
    if (row.status === 'waiting') entry.waiting += 1;
    else if (row.status === 'called') entry.called += 1;
    else if (row.status === 'in_progress') entry.inProgress += 1;
  }
  return counts;
}

export type QueueReport = {
  total: number;
  completed: number;
  cancelled: number;
  waiting: number;
  called: number;
  in_progress: number;
  lastActivity: string | null;
};

export async function getQueueReport(queueId: string): Promise<QueueReport> {
  const { data } = await supabase
    .from('tickets')
    .select('status, updated_at, created_at')
    .eq('queue_id', queueId);
  const tickets = data ?? [];
  const report: QueueReport = {
    total: tickets.length,
    completed: 0,
    cancelled: 0,
    waiting: 0,
    called: 0,
    in_progress: 0,
    lastActivity: null,
  };
  let last: string | null = null;
  for (const tk of tickets) {
    if (tk.status in report) {
      (report as any)[tk.status] += 1;
    }
    const ts = tk.updated_at ?? tk.created_at;
    if (ts && (!last || ts > last)) last = ts;
  }
  report.lastActivity = last;
  return report;
}
