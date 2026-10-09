-- J4 — Pro (assistants / drivers / agents): a consumer workspace to book on
-- behalf of other people.
--
-- A Pro subscriber keeps a private address book of *clients* (people they book
-- for, who have no Arrivio account) and books slots on their behalf. The
-- booking still belongs to the account (`tickets.user_id` = the pro); the
-- client is a nullable reference plus an off-platform "paid / not paid" note
-- (the pro collects from the client outside Arrivio — the platform never
-- touches ticket money).
--
-- `clients` is backend-only (RLS on, no policies), like slot_watches: every
-- read/write goes through the backend so the paid-plan gate cannot be bypassed
-- through PostgREST.

-- 1. Client address book (one row per account).
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  phone text,
  email text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists clients_owner_idx on public.clients(owner_id);

alter table public.clients enable row level security;
-- No policies on purpose: backend-only access.

-- 2. A ticket may be booked for a client, and carries the off-platform paid note.
alter table public.tickets
  add column if not exists client_id uuid references public.clients(id) on delete set null;
alter table public.tickets
  add column if not exists client_paid boolean;

-- The active-ticket guard is per (user, client): a pro may hold one active
-- ticket per client in a queue (and one for themselves, client_id null).
create index if not exists tickets_active_client_idx
  on public.tickets(queue_id, user_id, client_id)
  where status in ('waiting', 'called', 'in_progress');

-- 3. The Pro consumer plan. `feature_list` repeats the Personal items verbatim
-- so the subscription screen's union checklist marks them on this tier too.
insert into public.subscription_plans
  (id, name, description, price_monthly, commission_rate, flat_fee, max_queues,
   feature_list, features, kind, sort_order)
values
  ('consumer_pro', 'Pro', 'Book for clients, track who paid, and export your bookings.',
   9.99, null, null, null,
   '["Personal forecast windows", "Reminders before your booking", "Freed-slot alerts (up to 3 per month)",
     "Auto-apply freed slots", "Client list", "Book for a client",
     "Paid / not-paid tracking", "Export to CSV"]'::jsonb,
   '{"forecast_basic": true, "forecast_personal": true, "reminders": true,
     "freed_slots": true, "freed_slots_auto": true, "clients": true, "client_export": true}'::jsonb,
   'consumer', 3)
on conflict (id) do nothing;
