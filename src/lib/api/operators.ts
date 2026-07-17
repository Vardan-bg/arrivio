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
  assignments: string[];
};

export async function getQueueOperators(queueId: string): Promise<QueueOperator[]> {
  const { data: ops } = await supabase
    .from('queue_operators')
    .select('*, profile:operator_id(first_name, last_name)')
    .eq('queue_id', queueId)
    .order('created_at');
  if (!ops) return [];
  const operatorIds = ops.map((op) => op.operator_id);
  const { data: cats } = await supabase
    .from('operator_categories')
    .select('operator_id, assignment')
    .in('operator_id', operatorIds)
    .eq('queue_id', queueId);
  const assignmentsByOp: Record<string, string[]> = {};
  for (const c of cats ?? []) {
    if (!assignmentsByOp[c.operator_id]) assignmentsByOp[c.operator_id] = [];
    assignmentsByOp[c.operator_id].push(c.assignment);
  }
  return ops.map((op) => ({
    ...op,
    assignments: assignmentsByOp[op.operator_id] ?? [],
  }));
}

export async function inviteOperator(
  queueId: string,
  email: string,
  assignments: string[],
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
    p_assignments: assignments,
  });
  return 'ok';
}

export async function setOperatorAssignments(
  queueId: string,
  operatorId: string,
  assignments: string[],
): Promise<void> {
  await (supabase.rpc as any)('set_operator_assignments', {
    p_queue_id: queueId,
    p_operator_id: operatorId,
    p_assignments: assignments,
  });
}

export async function removeOperator(id: string): Promise<void> {
  await supabase.from('queue_operators').delete().eq('id', id);
}
