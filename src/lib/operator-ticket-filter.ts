/**
 * Which tickets an operator may act on in the console.
 *
 * Booking tickets are scoped to their slot day. Legacy walk-in tickets have no
 * slot at all, so they must be scoped by their creation day instead — otherwise
 * a checked-in walk-in never appears and staff cannot call it. The monitor
 * console already uses the same fallback.
 */
export type OperatorTicketDay = {
  status: string;
  slot_start: string | null;
  checked_in_at: string | null;
  created_at: string;
};

export function isOperatorVisibleTicket(
  ticket: OperatorTicketDay,
  { showHistory, now = new Date() }: { showHistory: boolean; now?: Date },
): boolean {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  // A called or in-progress service stays actionable regardless of its date;
  // it is already underway.
  if (ticket.status === 'in_progress' || ticket.status === 'called') return true;

  const when = ticket.slot_start ?? ticket.created_at;
  if (!when) return false;
  const day = new Date(when);
  if (Number.isNaN(day.getTime())) return false;
  day.setHours(0, 0, 0, 0);
  if (day < today) return false;
  if (!showHistory && day >= tomorrow) return false;

  // An unchecked booking whose slot already passed is owner-side noise; a
  // checked-in walk-in is intentionally served late.
  return !(
    ticket.status === 'waiting' &&
    ticket.slot_start != null &&
    ticket.checked_in_at == null &&
    new Date(ticket.slot_start) <= now
  );
}
