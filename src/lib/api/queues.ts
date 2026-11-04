import { supabase } from '@/lib/supabase';
import { apiFetch } from '@/lib/api-client';
import { localizedQueue } from '@/lib/entity-content';
import type { Tables, TablesInsert, TablesUpdate } from '@/types/database';
import type { EntityContent, Queue } from '@/types/entities';

export type { Queue };

/** One dated instance submitted with an attendance queue at creation. */
export type CreateQueueOccurrenceInput = {
  startsAt: string;
  endsAt: string;
  timezone?: string;
  capacity?: number | null;
};

/** Fields the create wizard sends; text lands in the source-locale row. */
export type CreateQueueInput = EntityContent &
  Pick<
    TablesInsert<'queues'>,
    | 'organization_id'
    | 'visibility'
    | 'mode'
    | 'status'
    | 'category'
    | 'capacity'
    | 'is_paid'
    | 'ticket_price'
    | 'currency'
    | 'slot_duration'
    | 'calendar_horizon'
    | 'cover_image_url'
    | 'latitude'
    | 'longitude'
    | 'working_hours'
    | 'monitor_auto_print'
    | 'monitor_qr_scanner'
    | 'default_locale'
  > & {
    /** Attendance mode only: the whole date schedule lands with the queue. */
    occurrences?: CreateQueueOccurrenceInput[];
    add_self_as_operator?: boolean;
  };

/**
 * Queue creation goes through the backend so the queue, its source-locale
 * content row and its attendance dates land in one transaction (a queue
 * without content would have no name anywhere).
 */
export async function createQueue(queue: CreateQueueInput): Promise<Queue> {
  const { queue: created } = await apiFetch<{ queue: Tables<'queues_with_content'> }>(
    '/api/queues',
    { method: 'POST', body: { ...queue } },
  );
  return localizedQueue(created);
}

/**
 * Clone a queue as a new event: same text, cover, category, location and
 * translations, no dates and no staff. The owner then only edits what differs
 * (poster, dates) instead of re-entering everything.
 */
export async function duplicateQueue(id: string): Promise<Queue> {
  const { queue } = await apiFetch<{ queue: Tables<'queues_with_content'> }>(
    `/api/queues/${id}/duplicate`,
    { method: 'POST' },
  );
  return localizedQueue(queue);
}

export async function getQueueById(id: string, locale?: string): Promise<Queue | null> {
  const { data } = await supabase
    .from('queues_with_content')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  return data ? localizedQueue(data, locale) : null;
}

/**
 * Resolve a short public alias (G9) to the canonical queue id. The alias is an
 * alternative to the UUID in copied/printed links; it carries no extra access
 * (RLS still decides whether the queue is readable). Invalid aliases never
 * reach PostgREST.
 */
export async function getQueueIdByPublicCode(publicCode: string): Promise<string | null> {
  const code = publicCode.trim().toLowerCase();
  if (!/^q-[0-9a-f]{4,32}$/.test(code)) return null;
  const { data } = await supabase
    .from('queues_with_content')
    .select('id')
    .eq('public_code', code)
    .maybeSingle();
  return data?.id ?? null;
}

export async function getMyQueues(ownerId: string, locale?: string): Promise<Queue[]> {
  const { data } = await supabase
    .from('queues_with_content')
    .select('*')
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: false });
  return (data ?? []).map((row) => localizedQueue(row, locale));
}

export async function getOrganizationQueues(orgId: string, locale?: string): Promise<Queue[]> {
  const { data } = await supabase
    .from('queues_with_content')
    .select('*')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false });
  return (data ?? []).map((row) => localizedQueue(row, locale));
}

export async function updateQueue(
  id: string,
  updates: Partial<TablesUpdate<'queues'>>,
): Promise<Queue | null> {
  const { data, error } = await supabase
    .from('queues')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  // The update returns base-row columns only; re-read through the view so the
  // caller keeps the resolved content fields.
  if (!data) return null;
  return getQueueById(id);
}

export type MonitorTheme = 'auto' | 'light' | 'dark';

/** Queue staff (including the entrance monitor) can set the monitor display theme. */
export async function saveMonitorTheme(queueId: string, theme: MonitorTheme): Promise<void> {
  await apiFetch<{ monitor_theme: string }>(`/api/queues/${queueId}/monitor-theme`, {
    method: 'PATCH',
    body: { monitorTheme: theme },
  });
}

export async function getActiveQueues(locale?: string): Promise<Queue[]> {
  const { data } = await supabase
    .from('queues_with_content')
    .select('*')
    .eq('status', 'active')
    .eq('visibility', 'listed')
    .eq('organization_status', 'confirmed')
    .order('created_at', { ascending: false });
  return (data ?? []).map((row) => localizedQueue(row, locale));
}

export async function getMyOperatorQueues(locale?: string): Promise<Queue[]> {
  const { queues } = await apiFetch<{ queues: Tables<'queues_with_content'>[] }>(
    '/api/operators/me/queues',
  );
  return queues.map((row) => localizedQueue(row, locale));
}

export type QueueLiveCounts = {
  waiting: number;
  called: number;
  inProgress: number;
};

export async function getQueuesLiveCounts(
  queueIds: string[],
): Promise<Record<string, QueueLiveCounts>> {
  if (queueIds.length === 0) return {};
  const { data } = await supabase
    .from('tickets')
    .select('queue_id,status')
    .in('queue_id', queueIds)
    .in('status', ['waiting', 'called', 'in_progress']);
  const counts: Record<string, QueueLiveCounts> = {};
  for (const row of data ?? []) {
    const entry =
      counts[row.queue_id] ?? (counts[row.queue_id] = { waiting: 0, called: 0, inProgress: 0 });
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
