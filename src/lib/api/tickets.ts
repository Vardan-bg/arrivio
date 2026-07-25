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

async function recomputePositions(queueId: string): Promise<void> {
  const { data } = await supabase
    .from('tickets')
    .select('id')
    .eq('queue_id', queueId)
    .in('status', ['waiting', 'called', 'in_progress'])
    .order('position', { ascending: true });
  if (!data) return;
  for (let i = 0; i < data.length; i++) {
    await supabase.from('tickets').update({ position: i + 1 }).eq('id', data[i].id);
  }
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
  if (data && (status === 'cancelled' || status === 'no_show')) {
    await recomputePositions(data.queue_id);
  }
  return data;
}

function makeConfirmationCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export async function cancelTicket(ticketId: string): Promise<void> {
  const { data: t } = await supabase
    .from('tickets')
    .select('queue_id, position')
    .eq('id', ticketId)
    .single();
  await supabase.from('tickets').update({ status: 'cancelled' }).eq('id', ticketId);
  if (t) await recomputePositions(t.queue_id);
}

export async function verifyTicket(
  ticketId: string,
  code: string,
): Promise<{ valid: boolean; message: string }> {
  const { data: ticket } = await supabase
    .from('tickets')
    .select('confirmation_code, check_in_deadline, slot_start, queue_id')
    .eq('id', ticketId)
    .single();
  if (!ticket) return { valid: false, message: 'Ticket not found' };
  if (ticket.confirmation_code !== code) return { valid: false, message: 'Code mismatch' };
  if (ticket.check_in_deadline && new Date(ticket.check_in_deadline) < new Date()) {
    await supabase.from('tickets').update({ status: 'cancelled' }).eq('id', ticketId);
    await recomputePositions(ticket.queue_id);
    return { valid: false, message: 'Expired' };
  }
  const now = new Date();
  const checkedInAt = ticket.slot_start && now < new Date(ticket.slot_start)
    ? ticket.check_in_deadline ?? ticket.slot_start
    : now.toISOString();
  await supabase.from('tickets').update({ checked_in_at: checkedInAt }).eq('id', ticketId);
  return { valid: true, message: 'Verified' };
}

export type BookTicketInput = {
  queueId: string;
  userId: string;
  assignmentId?: string | null;
  slotStart?: Date | null;
  slotEnd?: Date | null;
};

export async function checkActiveTicket(
  queueId: string,
  userId: string,
): Promise<boolean> {
  const { count } = await supabase
    .from('tickets')
    .select('id', { count: 'exact', head: true })
    .eq('queue_id', queueId)
    .eq('user_id', userId)
    .in('status', ['waiting', 'called', 'in_progress']);
  return (count ?? 0) > 0;
}

export async function bookTicket(input: BookTicketInput): Promise<Ticket | null> {
  const { queueId, userId, assignmentId = null, slotStart = null, slotEnd = null } = input;

  // Check slot capacity if slot_start is set
  if (slotStart) {
    const { data: queue } = await supabase
      .from('queues')
      .select('slot_capacity, slot_duration')
      .eq('id', queueId)
      .maybeSingle();
    if (queue?.slot_capacity) {
      const slotStartStr = slotStart.toISOString();
      const { count } = await supabase
        .from('tickets')
        .select('id', { count: 'exact', head: true })
        .eq('queue_id', queueId)
        .eq('slot_start', slotStartStr)
        .in('status', ['waiting', 'called', 'in_progress']);
      if ((count ?? 0) >= queue.slot_capacity) return null;
    }
  }

  const { data: nextData } = await supabase.rpc('get_next_ticket_number', { q_id: queueId });
  const next = nextData as { count: number; max_pos: number } | null;
  const seq = (next?.count ?? 0) + 1;
  const nextPos = (next?.max_pos ?? 0) + 1;
  const ticketNumber = `TKT-${String(seq).padStart(3, '0')}`;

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
      check_in_deadline: slotStart ? slotStart.toISOString() : null,
    })
    .select()
    .single();
  return data;
}

export async function registerWalkin(
  queueId: string,
  userId: string,
  assignmentId?: string | null,
): Promise<Ticket | null> {
  const { data: nextData } = await supabase.rpc('get_next_ticket_number', { q_id: queueId });
  const next = nextData as { count: number; max_pos: number } | null;
  const seq = (next?.count ?? 0) + 1;
  const nextPos = (next?.max_pos ?? 0) + 1;
  const ticketNumber = `TKT-${String(seq).padStart(3, '0')}`;

  const { data } = await supabase
    .from('tickets')
    .insert({
      queue_id: queueId,
      user_id: userId,
      position: nextPos,
      status: 'waiting',
      booking_time: new Date().toISOString(),
      ticket_number: ticketNumber,
      assignment_id: assignmentId ?? null,
      checked_in_at: new Date().toISOString(),
    })
    .select()
    .single();
  return data;
}

export async function extendCheckInDeadline(
  ticketId: string,
  minutes: number,
): Promise<Ticket | null> {
  const { data: ticket } = await supabase
    .from('tickets')
    .select('check_in_deadline')
    .eq('id', ticketId)
    .single();
  if (!ticket) return null;
  const current = ticket.check_in_deadline ? new Date(ticket.check_in_deadline) : new Date();
  const updated = new Date(current.getTime() + minutes * 60000);
  const { data } = await supabase
    .from('tickets')
    .update({ check_in_deadline: updated.toISOString() })
    .eq('id', ticketId)
    .select()
    .single();
  return data;
}
