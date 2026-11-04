import { apiFetch } from '@/lib/api-client';
import { localizedQueue } from '@/lib/entity-content';
import type { Queue } from '@/types/entities';
import type { Tables } from '@/types/database';

export type LaunchData = {
  queue: Queue;
  services: { id: string; name: string; parent_id: string | null; operator_count: number }[];
  operators: { operator_id: string; status: string }[];
  occurrences: {
    id: string;
    starts_at: string;
    ends_at: string;
    status: string;
    capacity: number | null;
    registration_open_at: string | null;
    registration_close_at: string | null;
  }[];
  publication: { draft_revision: number; published_revision: number | null } | null;
  ownUserId: string;
};
export async function getQueueLaunch(id: string): Promise<LaunchData> {
  const data = await apiFetch<Omit<LaunchData, 'queue'> & { queue: Tables<'queues_with_content'> }>(
    `/api/queues/${id}/launch`,
  );
  return { ...data, queue: localizedQueue(data.queue) };
}
export const setupOwnService = (id: string, name: string) =>
  apiFetch(`/api/queues/${id}/setup-service`, { method: 'POST', body: { name } });
