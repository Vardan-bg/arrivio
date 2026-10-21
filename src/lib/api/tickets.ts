import { supabase } from '@/lib/supabase';
import { apiFetch } from '@/lib/api-client';
import { localizedEntityContent } from '@/lib/entity-content';
import { ACTIVE_TICKET_STATUSES } from '@/lib/ticket-status';
import type { Tables, TablesInsert } from '@/types/database';

type Ticket = Tables<'tickets'>;

export async function getQueueTickets(queueId: string): Promise<Ticket[]> {
  const { data } = await supabase
    .from('tickets')
    .select('*, profile:user_id(first_name, last_name)')
    .eq('queue_id', queueId)
    .order('position', { ascending: true });
  return data ?? [];
}

export async function getMyTickets(
  userId: string,
  locale?: string,
): Promise<(Ticket & { queue: { name: string | null } })[]> {
  const { data } = await supabase
    .from('tickets')
    .select('*, queue:queues_with_content(default_locale, translations)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  type Row = Ticket & {
    queue: { default_locale: string | null; translations: unknown } | null;
  };
  return ((data ?? []) as unknown as Row[]).map(({ queue, ...ticket }) => ({
    ...ticket,
    queue: {
      name: queue
        ? localizedEntityContent(queue.translations, queue.default_locale, locale).name
        : null,
    },
  }));
}

/**
 * Staff status transition (call / start / complete / cancel / no-show).
 * Runs on the backend with a server-side staff check.
 */
export async function updateTicketStatus(
  ticketId: string,
  status: TablesInsert<'tickets'>['status'],
): Promise<Ticket | null> {
  const res = await apiFetch<{ ticket: Ticket }>(`/api/tickets/${ticketId}/status`, {
    method: 'POST',
    body: { status },
  });
  return res.ticket;
}

/** Cancel a ticket (owner or staff). Backend enforces authorization. */
export async function cancelTicket(ticketId: string): Promise<void> {
  await apiFetch(`/api/tickets/${ticketId}/cancel`, { method: 'POST' });
}

/**
 * Staff: move an active ticket to another service of the queue (operator
 * redirect). Backend enforces the staff check and the service scope.
 */
export async function redirectTicket(
  ticketId: string,
  assignmentId: string,
): Promise<Ticket | null> {
  const res = await apiFetch<{ ticket: Ticket }>(`/api/tickets/${ticketId}/redirect`, {
    method: 'POST',
    body: { assignmentId },
  });
  return res.ticket;
}

/**
 * Verify a confirmation code for a queue (staff-only). Lookup happens
 * server-side; returns validity plus the checked-in ticket when valid.
 */
export async function verifyTicket(
  queueId: string,
  code: string,
): Promise<{ valid: boolean; message: string; ticket?: Ticket }> {
  try {
    const res = await apiFetch<{ valid: true; ticket: Ticket }>('/api/tickets/verify', {
      method: 'POST',
      body: { queueId, code },
    });
    return { valid: true, message: 'Verified', ticket: res.ticket };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Verification failed';
    return { valid: false, message: /expired/i.test(msg) ? 'Expired' : msg };
  }
}

export type BookTicketInput = {
  queueId: string;
  userId?: string;
  assignmentId?: string | null;
  slotStart?: Date | null;
  slotEnd?: Date | null;
  /** J4: book on behalf of one of the account's clients (Pro feature). */
  clientId?: string | null;
};

export async function checkActiveTicket(queueId: string, userId: string): Promise<boolean> {
  const { count } = await supabase
    .from('tickets')
    .select('id', { count: 'exact', head: true })
    .eq('queue_id', queueId)
    .eq('user_id', userId)
    .in('status', [...ACTIVE_TICKET_STATUSES]);
  return (count ?? 0) > 0;
}

/**
 * Book a ticket. Paid queues work the same way — the price is informational
 * (the customer pays the organizer at the venue) and the platform never
 * collects ticket money. The user is taken from the auth token; booking is
 * atomic (advisory-locked per queue).
 */
export async function bookTicket(input: BookTicketInput): Promise<Ticket | null> {
  const res = await apiFetch<{ ticket: Ticket }>('/api/tickets/book', {
    method: 'POST',
    body: {
      queueId: input.queueId,
      assignmentId: input.assignmentId ?? null,
      slotStart: input.slotStart?.toISOString() ?? null,
      slotEnd: input.slotEnd?.toISOString() ?? null,
      clientId: input.clientId ?? null,
    },
  });
  return res.ticket;
}

/** J4: record whether the client paid the pro (off-platform note). */
export async function setTicketClientPaid(ticketId: string, paid: boolean): Promise<void> {
  await apiFetch(`/api/tickets/${ticketId}/client-paid`, {
    method: 'POST',
    body: { paid },
  });
}

/**
 * Staff registers a walk-in for the given user (checked in immediately).
 * The caller must be queue staff; enforced server-side.
 */
export async function registerWalkin(
  queueId: string,
  userId?: string | null,
  assignmentId?: string | null,
): Promise<Ticket | null> {
  const res = await apiFetch<{ ticket: Ticket }>('/api/tickets/walkin', {
    method: 'POST',
    body: { queueId, userId: userId ?? null, assignmentId: assignmentId ?? null },
  });
  return res.ticket;
}

export async function extendCheckInDeadline(
  ticketId: string,
  minutes: number,
): Promise<Ticket | null> {
  const res = await apiFetch<{ ticket: Ticket }>(`/api/tickets/${ticketId}/extend`, {
    method: 'POST',
    body: { minutes },
  });
  return res.ticket;
}
