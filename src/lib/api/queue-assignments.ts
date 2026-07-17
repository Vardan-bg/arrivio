import { supabase } from '@/lib/supabase';
import type { Tables, TablesUpdate } from '@/types/database';

export type QueueAssignment = Tables<'queue_assignments'>;

export async function getQueueAssignments(queueId: string): Promise<QueueAssignment[]> {
  const { data } = await supabase
    .from('queue_assignments')
    .select('*')
    .eq('queue_id', queueId)
    .order('sort_order');
  return data ?? [];
}

export async function createAssignment(
  queueId: string,
  name: string,
  parentId?: string | null,
): Promise<QueueAssignment | null> {
  const { data } = await supabase
    .from('queue_assignments')
    .insert({ queue_id: queueId, name, parent_id: parentId ?? null })
    .select()
    .single();
  return data;
}

export async function updateAssignment(
  id: string,
  updates: TablesUpdate<'queue_assignments'>,
): Promise<QueueAssignment | null> {
  const { data } = await supabase
    .from('queue_assignments')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  return data;
}

export async function deleteAssignment(id: string): Promise<void> {
  await supabase.from('queue_assignments').delete().eq('id', id);
}
