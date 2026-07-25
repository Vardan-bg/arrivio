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

export async function getQueueOperators(queueId: string, orgId?: string): Promise<QueueOperator[]> {
  const { data: ops } = await supabase
    .from('queue_operators')
    .select('*, profile:operator_id(first_name, last_name)')
    .eq('queue_id', queueId)
    .order('created_at');
  if (!ops) return [];
  const operatorIds = ops.map((op) => op.operator_id);
  const [queueRels, globalAsgns] = await Promise.all([
    supabase
      .from('operator_assignments')
      .select('operator_id, assignment_id')
      .in('operator_id', operatorIds)
      .eq('queue_id', queueId),
    orgId
      ? supabase.from('queue_assignments').select('id').eq('organization_id', orgId).eq('scope', 'org')
      : Promise.resolve({ data: [] }),
  ]);
  const globalIds = globalAsgns?.data?.map((a) => a.id) ?? [];
  let allRels = queueRels?.data ?? [];
  if (orgId && globalIds.length > 0) {
    const { data: globalRels } = await supabase
      .from('operator_assignments')
      .select('operator_id, assignment_id')
      .in('operator_id', operatorIds)
      .in('assignment_id', globalIds);
    if (globalRels) allRels = [...allRels, ...globalRels];
  }
  const assignmentIds = [...new Set(allRels.map((r) => r.assignment_id))];
  const { data: names } = assignmentIds.length > 0
    ? await supabase.from('queue_assignments').select('id, name').in('id', assignmentIds)
    : { data: [] };
  const nameMap: Record<string, string> = {};
  for (const n of names ?? []) nameMap[n.id] = n.name;
  const assignmentsByOp: Record<string, { id: string; name: string }[]> = {};
  for (const r of allRels) {
    if (!assignmentsByOp[r.operator_id]) assignmentsByOp[r.operator_id] = [];
    assignmentsByOp[r.operator_id].push({ id: r.assignment_id, name: nameMap[r.assignment_id] ?? '' });
  }
  return ops.map((op) => ({
    ...op,
    assignments: assignmentsByOp[op.operator_id] ?? [],
  }));
}

export async function getMyOperatorAssignmentIds(
  queueId: string,
  operatorId: string,
  orgId?: string,
): Promise<string[]> {
  const { data: queueRels } = await supabase
    .from('operator_assignments')
    .select('assignment_id')
    .eq('operator_id', operatorId)
    .eq('queue_id', queueId);
  const ids = new Set(queueRels?.map((r) => r.assignment_id) ?? []);
  if (orgId) {
    const { data: globalAsgns } = await supabase
      .from('queue_assignments')
      .select('id')
      .eq('organization_id', orgId)
      .eq('scope', 'org');
    const globalIds = globalAsgns?.map((a) => a.id) ?? [];
    if (globalIds.length > 0) {
      const { data: globalRels } = await supabase
        .from('operator_assignments')
        .select('assignment_id')
        .eq('operator_id', operatorId)
        .in('assignment_id', globalIds);
      for (const r of globalRels ?? []) ids.add(r.assignment_id);
    }
  }
  return [...ids];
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
  operatorId: string,
  assignmentIds: string[],
  queueId?: string,
  orgId?: string,
): Promise<void> {
  // Scope delete to only what this context manages: queue-level + global
  let globalIds: string[] = [];
  if (orgId) {
    const { data } = await supabase
      .from('queue_assignments')
      .select('id')
      .eq('organization_id', orgId)
      .eq('scope', 'org');
    globalIds = data?.map((a) => a.id) ?? [];
  }
  if (queueId) {
    await supabase.from('operator_assignments').delete().eq('operator_id', operatorId).eq('queue_id', queueId);
  }
  if (globalIds.length > 0) {
    await supabase.from('operator_assignments').delete().eq('operator_id', operatorId).in('assignment_id', globalIds);
  }
  if (assignmentIds.length === 0) return;
  const { data: assignments } = await supabase
    .from('queue_assignments')
    .select('id, scope, queue_id')
    .in('id', assignmentIds);
  const rows: { operator_id: string; assignment_id: string; queue_id: string | null }[] = [];
  for (const a of assignments ?? []) {
    rows.push({
      operator_id: operatorId,
      assignment_id: a.id,
      queue_id: a.scope === 'queue' ? a.queue_id : null,
    });
  }
  if (rows.length > 0) {
    await supabase.from('operator_assignments').insert(rows as any);
  }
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
