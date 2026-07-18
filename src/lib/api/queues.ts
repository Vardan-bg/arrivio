import { supabase } from '@/lib/supabase';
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

export async function deleteQueue(id: string): Promise<void> {
  await supabase.from('queues').delete().eq('id', id);
}

export async function getActiveQueues(): Promise<Queue[]> {
  const { data } = await supabase
    .from('queues')
    .select('*, organization:organizations(name)')
    .eq('status', 'active')
    .order('created_at', { ascending: false });
  return data ?? [];
}

export async function getMyOperatorQueues(): Promise<(Queue & { organization: { name: string } | null })[]> {
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) return [];
  const { data: ops } = await supabase
    .from('queue_operators')
    .select('queue_id')
    .eq('operator_id', user.user.id)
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
