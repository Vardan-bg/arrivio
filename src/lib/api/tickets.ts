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

  // Server-side validations

  // 1. Past time check
  if (slotStart && slotStart <= new Date()) return null;

  // 2. Double-booking prevention
  const { count: activeCount } = await supabase
    .from('tickets')
    .select('id', { count: 'exact', head: true })
    .eq('queue_id', queueId)
    .eq('user_id', userId)
    .in('status', ['waiting', 'called', 'in_progress']);
  if ((activeCount ?? 0) > 0) return null;

  // 3. Operator-availability capacity check (queue-wide)
  if (slotStart) {
    const slotStartStr = slotStart.toISOString();

    const { data: crew } = await supabase.rpc('get_queue_operator_count', { p_queue_id: queueId });
    const maxCrew = Math.max(crew ?? 1, 1);

    const { count } = await supabase
      .from('tickets')
      .select('id', { count: 'exact', head: true })
      .eq('queue_id', queueId)
      .in('status', ['waiting', 'called', 'in_progress'])
      .eq('slot_start', slotStartStr);
    if ((count ?? 0) >= maxCrew) return null;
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

  const checkedInAt = new Date();

  let slotStart: string | null = null;
  const { data: queue } = await supabase
    .from('queues')
    .select('slot_duration, working_hours')
    .eq('id', queueId)
    .single();

  if (queue?.slot_duration && queue?.working_hours) {
    const todayKey = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][checkedInAt.getDay()];
    const hours = (queue.working_hours as Record<string, { start?: string; end?: string }>)[todayKey];

    if (hours?.start && hours?.end) {
      const [sh, sm] = hours.start.split(':').map(Number);
      const [eh, em] = hours.end.split(':').map(Number);
      const dayStart = new Date(checkedInAt.getFullYear(), checkedInAt.getMonth(), checkedInAt.getDate());
      dayStart.setHours(sh, sm, 0, 0);
      const dayEnd = new Date(checkedInAt.getFullYear(), checkedInAt.getMonth(), checkedInAt.getDate());
      dayEnd.setHours(eh, em, 0, 0);

      // Generate all future slots for today
      const slots: Date[] = [];
      const cur = new Date(dayStart);
      while (cur < dayEnd) {
        if (cur > checkedInAt) slots.push(new Date(cur));
        cur.setMinutes(cur.getMinutes() + queue.slot_duration);
      }

      if (slots.length > 0) {
        // Count ALL active tickets per slot (any assignment — operator has work)
        const { data: tickets } = await supabase
          .from('tickets')
          .select('slot_start')
          .eq('queue_id', queueId)
          .in('status', ['waiting', 'called', 'in_progress'])
          .gte('slot_start', dayStart.toISOString())
          .lt('slot_start', dayEnd.toISOString());

        const counts: Record<string, number> = {};
        for (const t of tickets ?? []) {
          if (t.slot_start) {
            const key = new Date(t.slot_start).toISOString();
            counts[key] = (counts[key] ?? 0) + 1;
          }
        }
        // Get total operators in queue as capacity threshold
        const { data: crew } = await supabase.rpc('get_queue_operator_count', { p_queue_id: queueId });
        const maxCrew = Math.max(crew ?? 1, 1);
        // Find first slot with capacity
        slotStart = slots[0].toISOString();
        for (const slot of slots) {
          const s = slot.toISOString();
          if ((counts[s] ?? 0) < maxCrew) {
            slotStart = s;
            break;
          }
        }
      }
    }
  }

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
      slot_start: slotStart,
      check_in_deadline: slotStart,
      checked_in_at: checkedInAt.toISOString(),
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
    .select('check_in_deadline, queue_id')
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
  // Reorder waiting list by check_in_deadline ASC
  if (data && ticket.queue_id) {
    const { data: waiting } = await supabase
      .from('tickets')
      .select('id')
      .eq('queue_id', ticket.queue_id)
      .in('status', ['waiting', 'called', 'in_progress'])
      .order('check_in_deadline', { ascending: true, nullsFirst: true })
      .order('position', { ascending: true });
    if (waiting) {
      for (let i = 0; i < waiting.length; i++) {
        await supabase.from('tickets').update({ position: i + 1 }).eq('id', waiting[i].id);
      }
    }
  }
  return data;
}
