import { supabase } from '@/lib/supabase';

export type QueueOperator = {
  id: string;
  queue_id: string;
  operator_id: string;
  is_active: boolean;
  invited_by: string | null;
  created_at: string;
  profile: {
    first_name: string | null;
    last_name: string | null;
  } | null;
  assignments: { id: string; name: string }[];
};

export async function getQueueOperators(queueId: string): Promise<QueueOperator[]> {
  const { data: ops } = await supabase
    .from('queue_operators')
    .select('*, profile:operator_id(first_name, last_name)')
    .eq('queue_id', queueId)
    .order('created_at');
  if (!ops) return [];
  const operatorIds = ops.map((op) => op.operator_id);
  const { data: rels } = await supabase
    .from('operator_assignments')
    .select('operator_id, assignment_id')
    .in('operator_id', operatorIds)
    .eq('queue_id', queueId);
  const assignmentIds = [...new Set(rels?.map((r) => r.assignment_id) ?? [])];
  const { data: names } = assignmentIds.length > 0
    ? await supabase.from('queue_assignments').select('id, name').in('id', assignmentIds)
    : { data: [] };
  const nameMap: Record<string, string> = {};
  for (const n of names ?? []) nameMap[n.id] = n.name;
  const assignmentsByOp: Record<string, { id: string; name: string }[]> = {};
  for (const r of rels ?? []) {
    if (!assignmentsByOp[r.operator_id]) assignmentsByOp[r.operator_id] = [];
    assignmentsByOp[r.operator_id].push({ id: r.assignment_id, name: nameMap[r.assignment_id] ?? '' });
  }
  return ops.map((op) => ({
    ...op,
    assignments: assignmentsByOp[op.operator_id] ?? [],
  }));
}

export async function inviteOperator(
  queueId: string,
  email: string,
  assignmentIds: string[],
): Promise<'ok' | 'not_found' | 'already_operator'> {
  const { data: profile } = await supabase
    .from('profiles')
    .select('id')
    .eq('email', email)
    .maybeSingle();
  if (!profile) return 'not_found';
  const { data: existing } = await supabase
    .from('queue_operators')
    .select('id')
    .eq('queue_id', queueId)
    .eq('operator_id', profile.id)
    .maybeSingle();
  if (existing) return 'already_operator';
  await (supabase.rpc as any)('add_queue_operator', {
    p_queue_id: queueId,
    p_operator_id: profile.id,
    p_assignment_ids: assignmentIds,
  });
  return 'ok';
}

export async function setOperatorAssignments(
  queueId: string,
  operatorId: string,
  assignmentIds: string[],
): Promise<void> {
  await (supabase.rpc as any)('set_operator_assignments', {
    p_queue_id: queueId,
    p_operator_id: operatorId,
    p_assignment_ids: assignmentIds,
  });
}

export async function removeOperator(id: string): Promise<void> {
  await supabase.from('queue_operators').delete().eq('id', id);
}
