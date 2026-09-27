import type { Tables } from '@/types/database';

type Ticket = Tables<'tickets'>;

/** Ticket statuses that still count as an open/active booking. */
export const ACTIVE_TICKET_STATUSES = ['waiting', 'called', 'in_progress'] as const;

/**
 * A ticket belongs in the archive once its status is terminal (completed /
 * cancelled / no-show) or its scheduled slot has already passed — an open
 * ticket for a past slot is stale, not something to act on.
 */
export function isArchivedTicket(
  ticket: Pick<Ticket, 'status' | 'slot_start' | 'slot_end'>,
  now: number = Date.now(),
): boolean {
  if (!(ACTIVE_TICKET_STATUSES as readonly string[]).includes(ticket.status)) return true;
  // Being served now: the slot may have started in the past — still active.
  if (ticket.status === 'in_progress') return false;
  const end = ticket.slot_end ?? ticket.slot_start;
  return end != null && new Date(end).getTime() < now;
}
