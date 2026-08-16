import type { Tables } from '@/types/database';
import { apiFetch } from '@/lib/api-client';

export type QueueAssignment = Tables<'queue_assignments'>;

export async function getQueueAssignments(queueId: string): Promise<QueueAssignment[]> {
  const { assignments } = await apiFetch<{ assignments: QueueAssignment[] }>(
    `/api/queues/${queueId}/assignments`,
  );
  return assignments;
}

export async function getOrgAssignments(orgId: string): Promise<QueueAssignment[]> {
  const { assignments } = await apiFetch<{ assignments: QueueAssignment[] }>(
    `/api/orgs/${orgId}/assignments`,
  );
  return assignments;
}

export async function getAllAssignments(
  queueId: string,
  orgId: string,
): Promise<{ global: QueueAssignment[]; local: QueueAssignment[] }> {
  return apiFetch(`/api/assignments?queueId=${queueId}&orgId=${orgId}`);
}

export async function createAssignment(
  queueId: string,
  name: string,
  parentId?: string | null,
): Promise<QueueAssignment | null> {
  const { assignment } = await apiFetch<{ assignment: QueueAssignment }>('/api/assignments', {
    method: 'POST',
    body: {
      queueId,
      name,
      ...(parentId ? { parentId } : {}),
    },
  });
  return assignment;
}

export async function createOrgAssignment(
  orgId: string,
  name: string,
  parentId?: string | null,
): Promise<QueueAssignment | null> {
  const { assignment } = await apiFetch<{ assignment: QueueAssignment }>('/api/assignments', {
    method: 'POST',
    body: {
      orgId,
      name,
      ...(parentId ? { parentId } : {}),
    },
  });
  return assignment;
}

export async function updateAssignment(
  id: string,
  updates: Partial<QueueAssignment>,
): Promise<QueueAssignment | null> {
  const { assignment } = await apiFetch<{ assignment: QueueAssignment }>(`/api/assignments/${id}`, {
    method: 'PATCH',
    body: updates,
  });
  return assignment;
}

export async function deleteAssignment(id: string): Promise<void> {
  await apiFetch(`/api/assignments/${id}`, { method: 'DELETE' });
}