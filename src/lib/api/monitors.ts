import { apiFetch } from '@/lib/api-client';

export type MonitorCredentials = { email: string; password?: string };

export async function createQueueMonitor(queueId: string): Promise<MonitorCredentials | null> {
  const { email, password } = await apiFetch<MonitorCredentials>(`/api/queues/${queueId}/monitors`, {
    method: 'POST',
  });
  return { email, password };
}

export async function changeMonitorPassword(queueId: string, newPassword: string): Promise<MonitorCredentials | null> {
  const creds = await apiFetch<MonitorCredentials>(`/api/queues/${queueId}/monitors/password`, {
    method: 'PATCH',
    body: { password: newPassword },
  });
  return creds;
}

export async function getQueueMonitorCredentials(queueId: string): Promise<MonitorCredentials | null> {
  const { monitor } = await apiFetch<{ monitor: MonitorCredentials | null }>(
    `/api/queues/${queueId}/monitors`,
  );
  return monitor;
}