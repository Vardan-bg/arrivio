import { supabase } from '@/lib/supabase';
import type { Json } from '@/types/database';

export type QueueOperator = {
  id: string;
  queue_id: string;
  operator_id: string;
  status: string;
  invited_by: string | null;
  created_at: string;
  profile: {
    first_name: string | null;
    last_name: string | null;
  } | null;
  assignments: { id: string; name: string }[];
};

export type PendingInvitation = {
  id: string;
  queue_id: string;
  email: string;
  token: string;
  metadata: Json;
  created_at: string;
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

export async function getMyOperatorAssignmentIds(queueId: string, operatorId: string): Promise<string[]> {
  const { data } = await supabase
    .from('operator_assignments')
    .select('assignment_id')
    .eq('queue_id', queueId)
    .eq('operator_id', operatorId);
  return data?.map((r) => r.assignment_id) ?? [];
}

export async function getPendingInvitations(queueId: string): Promise<PendingInvitation[]> {
  const { data } = await supabase
    .from('operator_invitations')
    .select('id, queue_id, email, token, metadata, created_at')
    .eq('queue_id', queueId)
    .eq('status', 'pending')
    .order('created_at');
  return data ?? [];
}

export async function inviteOperator(
  queueId: string,
  email: string,
  assignmentIds: string[],
): Promise<'ok' | 'already_invited'> {
  const { data: existing } = await supabase
    .from('operator_invitations')
    .select('id')
    .eq('queue_id', queueId)
    .eq('email', email)
    .eq('status', 'pending')
    .maybeSingle();
  if (existing) return 'already_invited';
  const { error } = await supabase.from('operator_invitations').insert({
    queue_id: queueId,
    email,
    invited_by: (await supabase.auth.getUser()).data.user?.id ?? '',
    metadata: (assignmentIds.length > 0 ? { assignment_ids: assignmentIds } : {}) as Json,
  });
  if (error) throw error;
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

export async function setOperatorStatus(id: string, status: string): Promise<void> {
  await supabase.from('queue_operators').update({ status }).eq('id', id);
}

export async function removeOperator(id: string): Promise<void> {
  await supabase.from('queue_operators').delete().eq('id', id);
}

export async function setInvitationAssignments(
  invitationId: string,
  assignmentIds: string[],
): Promise<void> {
  await supabase
    .from('operator_invitations')
    .update({ metadata: (assignmentIds.length > 0 ? { assignment_ids: assignmentIds } : {}) as Json })
    .eq('id', invitationId);
}

export async function removePendingInvitation(id: string): Promise<void> {
  await supabase.from('operator_invitations').delete().eq('id', id);
}
