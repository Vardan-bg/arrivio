-- Ticket writes are backend-only since the Fastify migration: booking,
-- cancellation, status transitions, walk-in registration, verification and the
-- operator service-redirect all run in the backend transaction with the
-- per-queue advisory lock and explicit capacity/state checks.
--
-- The PostgREST write policies only kept the pre-migration client path alive —
-- and they were unsafe for anything else: RLS carries no capacity or state
-- guard, so any signed-in user could insert themselves into a full or past
-- slot (several times) and update their own ticket's status/assignment,
-- bypassing the backend entirely. Reads remain policy-scoped
-- (`tickets_select`); there is no client write path left to keep policies for.
drop policy if exists tickets_insert on public.tickets;
drop policy if exists tickets_update on public.tickets;
drop policy if exists tickets_delete on public.tickets;
