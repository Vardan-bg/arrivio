-- supabase advisor (2026-10-09): the queue ticket list
-- (src/lib/api/tickets.ts getQueueTickets) filters by queue_id and orders by
-- position. Existing tickets_queue_status_idx is (queue_id, status) and cannot
-- serve the sort, so the planner sorts the whole per-queue set. A composite
-- (queue_id, position) index lets the ordered page come back from an index
-- scan. Plain, not partial: the booking path always writes position
-- (bookTicketTx), so an IS NOT NULL predicate would not exclude anything.
-- Also backs get_next_ticket_number()'s max(position) per queue.
create index if not exists tickets_queue_position_idx
  on public.tickets (queue_id, "position");
