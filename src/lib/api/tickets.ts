import { supabase } from '@/lib/supabase';
import type { Tables, TablesInsert } from '@/types/database';

type Ticket = Tables<'tickets'>;

export async function joinQueue(
  queueId: string,
  userId: string,
): Promise<Ticket | null> {
  const { data: maxPos } = await supabase
    .from('tickets')
    .select('position')
    .eq('queue_id', queueId)
    .in('status', ['pending', 'called', 'in_progress'])
    .order('position', { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextPos = (maxPos?.position ?? 0) + 1;
  const { data } = await supabase
    .from('tickets')
    .insert({
      queue_id: queueId,
      user_id: userId,
      position: nextPos,
      status: 'pending',
      booking_time: new Date().toISOString(),
    })
    .select()
    .single();
  return data;
}

export async function getQueueTickets(queueId: string): Promise<Ticket[]> {
  const { data } = await supabase
    .from('tickets')
    .select('*, profile:user_id(first_name, last_name)')
    .eq('queue_id', queueId)
    .order('position', { ascending: true });
  return data ?? [];
}

export async function getMyTickets(userId: string): Promise<(Ticket & { queue: { name: string } })[]> {
  const { data } = await supabase
    .from('tickets')
    .select('*, queue:queue_id(name)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  return data ?? [];
}

export async function updateTicketStatus(
  ticketId: string,
  status: TablesInsert<'tickets'>['status'],
): Promise<Ticket | null> {
  const updates: Partial<TablesInsert<'tickets'>> = { status };
  if (status === 'in_progress') updates.service_start_time = new Date().toISOString();
  if (status === 'completed') updates.completion_time = new Date().toISOString();
  if (status === 'called') updates.checked_in_at = new Date().toISOString();
  const { data } = await supabase
    .from('tickets')
    .update(updates)
    .eq('id', ticketId)
    .select()
    .single();
  return data;
}

export async function getMyActiveTicket(queueId: string, userId: string): Promise<Ticket | null> {
  const { data } = await supabase
    .from('tickets')
    .select('*')
    .eq('queue_id', queueId)
    .eq('user_id', userId)
    .in('status', ['pending', 'called', 'in_progress'])
    .maybeSingle();
  return data;
}
