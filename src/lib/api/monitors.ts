import { supabase } from '@/lib/supabase';

type MonitorCredentials = { email: string; password: string };

export async function createQueueMonitor(queueId: string, password: string): Promise<MonitorCredentials | null> {
  const { data, error } = await supabase.functions.invoke('create-queue-monitor', {
    body: { queue_id: queueId, password },
  });
  if (error) { console.error('createQueueMonitor err', error); throw error; }
  return data as MonitorCredentials | null;
}

export async function changeMonitorPassword(queueId: string, newPassword: string): Promise<MonitorCredentials | null> {
  const { data, error } = await supabase.functions.invoke('change-monitor-password', {
    body: { queue_id: queueId, new_password: newPassword },
  });
  if (error) { console.error('changeMonitorPassword err', error); throw error; }
  return data as MonitorCredentials | null;
}

export async function getQueueMonitorCredentials(queueId: string): Promise<MonitorCredentials | null> {
  const { data, error } = await supabase.rpc('get_queue_monitor_credentials', { p_queue_id: queueId });
  if (error) throw error;
  return (data ?? [])[0] ?? null;
}

export async function hasQueueMonitor(queueId: string): Promise<boolean> {
  const { data } = await supabase.rpc('get_queue_monitor_credentials', { p_queue_id: queueId });
  return (data ?? []).length > 0;
}
