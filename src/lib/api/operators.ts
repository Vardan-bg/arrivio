import type { Json } from '@/types/database';
import { apiFetch } from '@/lib/api-client';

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
    email: string | null;
  } | null;
  assignments: { id: string; name: string }[];
};

type QueueOperatorApiRow = Omit<QueueOperator, 'profile'> & {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
};

export type PendingInvitation = {
  id: string;
  queue_id: string;
  email: string;
  token: string;
  metadata: Json;
  created_at: string;
  queue_name?: string | null;
  org_name?: string | null;
  invited_by_name?: string | null;
};

export async function getQueueOperators(queueId: string, orgId?: string): Promise<QueueOperator[]> {
  const { operators } = await apiFetch<{ operators: QueueOperatorApiRow[] }>(
    `/api/queues/${queueId}/operators${orgId ? `?orgId=${orgId}` : ''}`,
  );
  return operators.map(({ first_name, last_name, email, ...operator }) => ({
    ...operator,
    profile: { first_name, last_name, email },
  }));
}

export async function getMyOperatorAssignmentIds(
  queueId: string,
  _operatorId: string,
  orgId?: string,
): Promise<string[]> {
  const { assignmentIds } = await getMyOperatorWorkScope(queueId, orgId);
  return assignmentIds;
}

export async function getMyOperatorWorkScope(
  queueId: string,
  orgId?: string,
): Promise<{ assignmentIds: string[]; servingTicketIds: string[] }> {
  return apiFetch(
    `/api/operators/me/assignments?queueId=${queueId}${orgId ? `&orgId=${orgId}` : ''}`,
  );
}

export async function inviteOperator(
  queueId: string,
  email: string,
  assignmentIds: string[],
): Promise<PendingInvitation | null> {
  const { invitation } = await apiFetch<{ invitation: PendingInvitation }>(
    `/api/queues/${queueId}/operators/invite`,
    {
      method: 'POST',
      body: { email, assignmentIds },
    },
  );
  return invitation;
}

export async function getPendingInvitations(queueId: string): Promise<PendingInvitation[]> {
  const { invitations } = await apiFetch<{ invitations: PendingInvitation[] }>(
    `/api/queues/${queueId}/invitations/pending`,
  );
  return invitations;
}

export async function setInvitationAssignments(
  invitationId: string,
  assignmentIds: string[],
): Promise<void> {
  await apiFetch(`/api/invitations/${invitationId}/assignments`, {
    method: 'PUT',
    body: { assignmentIds },
  });
}

export async function setOperatorAssignments(
  operatorId: string,
  assignmentIds: string[],
  queueId?: string,
  orgId?: string,
): Promise<void> {
  await apiFetch(`/api/operators/${operatorId}/assignments`, {
    method: 'PUT',
    body: {
      assignmentIds,
      ...(queueId ? { queueId } : {}),
      ...(orgId ? { orgId } : {}),
    },
  });
}

export async function setOperatorStatus(id: string, status: string): Promise<void> {
  await apiFetch(`/api/queue-operators/${id}/status`, {
    method: 'PATCH',
    body: { status },
  });
}

export async function removeOperator(id: string): Promise<void> {
  await apiFetch(`/api/queue-operators/${id}`, { method: 'DELETE' });
}

export async function removePendingInvitation(id: string): Promise<void> {
  await apiFetch(`/api/invitations/${id}`, { method: 'DELETE' });
}
