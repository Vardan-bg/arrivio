import { supabase } from '@/lib/supabase';
import type { Tables, TablesInsert } from '@/types/database';

export type QueueAssignment = Tables<'queue_assignments'>;
export type QueueAssignmentInsert = TablesInsert<'queue_assignments'>;
export type QueueAssignmentUpdate = Partial<TablesInsert<'queue_assignments'>>;

/** Get queue-scoped (local) assignments */
export async function getQueueAssignments(queueId: string): Promise<QueueAssignment[]> {
  const { data } = await supabase
    .from('queue_assignments')
    .select('*')
    .eq('queue_id', queueId)
    .eq('scope', 'queue')
    .order('sort_order');
  return data ?? [];
}

/** Get org-scoped (global) assignments */
export async function getOrgAssignments(orgId: string): Promise<QueueAssignment[]> {
  const { data } = await supabase
    .from('queue_assignments')
    .select('*')
    .eq('organization_id', orgId)
    .eq('scope', 'org')
    .order('sort_order');
  return data ?? [];
}

/** Get both global + local assignments for a queue's org */
export async function getAllAssignments(queueId: string, orgId: string): Promise<{ global: QueueAssignment[]; local: QueueAssignment[] }> {
  const [global, local] = await Promise.all([
    getOrgAssignments(orgId),
    getQueueAssignments(queueId),
  ]);
  return { global, local };
}

/** Create a queue-scoped (local) assignment */
export async function createAssignment(
  queueId: string,
  name: string,
  parentId?: string | null,
): Promise<QueueAssignment | null> {
  const { data } = await supabase
    .from('queue_assignments')
    .insert({ queue_id: queueId, name, parent_id: parentId ?? null, scope: 'queue' } satisfies QueueAssignmentInsert)
    .select()
    .single();
  return data;
}

/** Create an org-scoped (global) assignment */
export async function createOrgAssignment(
  orgId: string,
  name: string,
  parentId?: string | null,
): Promise<QueueAssignment | null> {
  const { data } = await supabase
    .from('queue_assignments')
    .insert({ organization_id: orgId, name, parent_id: parentId ?? null, scope: 'org' } satisfies QueueAssignmentInsert)
    .select()
    .single();
  return data;
}

export async function updateAssignment(
  id: string,
  updates: Partial<QueueAssignmentUpdate>,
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
