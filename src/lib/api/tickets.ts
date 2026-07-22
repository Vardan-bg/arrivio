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
    .in('status', ['waiting', 'called', 'in_progress'])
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
      status: 'waiting',
      booking_time: new Date().toISOString(),
      confirmation_code: makeConfirmationCode(),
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
    .in('status', ['waiting', 'called', 'in_progress'])
    .order('created_at', { ascending: false })
    .limit(1);
  return data?.[0] ?? null;
}

function makeConfirmationCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export async function cancelTicket(ticketId: string): Promise<void> {
  await supabase.from('tickets').update({ status: 'cancelled' }).eq('id', ticketId);
}

export async function checkInByQueueId(queueId: string, userId: string): Promise<{ ok: boolean; msg: string }> {
  const ticket = await getMyActiveTicket(queueId, userId);
  if (!ticket) return { ok: false, msg: 'No active ticket' };
  if (ticket.status === 'called' || ticket.status === 'in_progress') return { ok: false, msg: 'Already checked in' };
  await supabase
    .from('tickets')
    .update({ status: 'called', checked_in_at: new Date().toISOString() })
    .eq('id', ticket.id);
  return { ok: true, msg: 'Checked in' };
}

export async function verifyTicket(
  ticketId: string,
  code: string,
): Promise<{ valid: boolean; message: string }> {
  const { data: ticket } = await supabase
    .from('tickets')
    .select('confirmation_code')
    .eq('id', ticketId)
    .single();
  if (!ticket) return { valid: false, message: 'Ticket not found' };
  if (ticket.confirmation_code !== code) return { valid: false, message: 'Code mismatch' };
  await supabase.from('tickets').update({ checked_in_at: new Date().toISOString() }).eq('id', ticketId);
  return { valid: true, message: 'Verified' };
}

export type BookTicketInput = {
  queueId: string;
  userId: string;
  assignmentId?: string | null;
  slotStart?: Date | null;
  slotEnd?: Date | null;
};

export async function bookTicket(input: BookTicketInput): Promise<Ticket | null> {
  const { queueId, userId, assignmentId = null, slotStart = null, slotEnd = null } = input;
  const { count } = await supabase
    .from('tickets')
    .select('id', { count: 'exact', head: true })
    .eq('queue_id', queueId);
  const seq = (count ?? 0) + 1;
  const ticketNumber = `TKT-${String(seq).padStart(3, '0')}`;

  const { data: maxPos } = await supabase
    .from('tickets')
    .select('position')
    .eq('queue_id', queueId)
    .in('status', ['waiting', 'called', 'in_progress'])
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
      status: 'waiting',
      booking_time: new Date().toISOString(),
      ticket_number: ticketNumber,
      confirmation_code: makeConfirmationCode(),
      assignment_id: assignmentId,
      slot_start: slotStart ? slotStart.toISOString() : null,
      slot_end: slotEnd ? slotEnd.toISOString() : null,
    })
    .select()
    .single();
  return data;
}
