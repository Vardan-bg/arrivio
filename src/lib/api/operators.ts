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
};

export async function getQueueOperators(queueId: string): Promise<QueueOperator[]> {
  const { data } = await supabase
    .from('queue_operators')
    .select('*, profile:operator_id(first_name, last_name)')
    .eq('queue_id', queueId)
    .order('created_at');
  return data ?? [];
}

export async function removeOperator(id: string): Promise<void> {
  await supabase.from('queue_operators').delete().eq('id', id);
}
