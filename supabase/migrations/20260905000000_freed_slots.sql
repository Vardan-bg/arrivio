-- J3 — freed-slot alerts + subscriber range picker.
--
-- A consumer subscriber picks a RANGE of slots they would accept ("tell me when
-- anything in this window frees up"). Three tables:
--
--   slot_watches   — one active range per (queue, user); FIFO is by created_at.
--   slot_offers    — the cascade of offers for one freed slot; at most one
--                    pending offer per (queue, slot). Decline/expiry promotes
--                    the next watcher.
--   slot_releases  — an outbox written by a trigger whenever a ticket gives its
--                    slot up (cancelled / no-show / moved to another slot). The
--                    backend consumes each row exactly once and opens the offer
--                    cascade; if nobody claims, the slot simply stays open.
--
-- All three are backend-only (RLS on, no policies): fairness (FIFO) must be
-- decided server-side and a watch is never read through PostgREST.

create table if not exists slot_watches (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references queues (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  range_start timestamptz not null,
  range_end timestamptz not null,
  auto_apply boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint slot_watches_range check (range_end > range_start)
);

-- One live range per user per queue; re-saving replaces it (deactivate + insert)
-- so the FIFO position is preserved from the first time they applied.
create unique index if not exists slot_watches_active_uidx
  on slot_watches (queue_id, user_id) where active;
create index if not exists slot_watches_queue_active_idx
  on slot_watches (queue_id, created_at) where active;

alter table slot_watches enable row level security;

create table if not exists slot_offers (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references queues (id) on delete cascade,
  watch_id uuid not null references slot_watches (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  slot_start timestamptz not null,
  slot_end timestamptz,
  status text not null default 'pending'
    check (status in ('pending', 'claimed', 'declined', 'expired')),
  auto boolean not null default false,
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

-- A slot can be locked for at most one subscriber at a time. The partial unique
-- index is what makes the cascade race-safe under concurrent release passes.
create unique index if not exists slot_offers_pending_uidx
  on slot_offers (queue_id, slot_start) where status = 'pending';
create index if not exists slot_offers_user_pending_idx
  on slot_offers (user_id, expires_at) where status = 'pending';
create index if not exists slot_offers_watch_idx on slot_offers (watch_id);

alter table slot_offers enable row level security;

create table if not exists slot_releases (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references queues (id) on delete cascade,
  slot_start timestamptz not null,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

-- One unprocessed release per (queue, slot) — repeated updates cannot stack.
create unique index if not exists slot_releases_unprocessed_uidx
  on slot_releases (queue_id, slot_start) where processed_at is null;
create index if not exists slot_releases_pending_idx
  on slot_releases (created_at) where processed_at is null;

alter table slot_releases enable row level security;

-- Enqueue a release whenever an active slot-holder gives the slot up: either it
-- leaves the active set (cancelled / no-show / completed) or it moves to another
-- slot (a claim that swaps the old spot away). Active means the same set of
-- statuses booking uses: waiting / called / in_progress.
create or replace function public.notify_slot_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.slot_start is not null
       and old.status::text in ('waiting', 'called', 'in_progress') then
      insert into public.slot_releases (queue_id, slot_start)
      values (old.queue_id, old.slot_start)
      on conflict (queue_id, slot_start) where processed_at is null do nothing;
      perform pg_notify(
        'arrivio_slot_freed',
        json_build_object('queue_id', old.queue_id, 'slot_start', old.slot_start)::text
      );
    end if;
    return old;
  end if;

  if old.slot_start is not null
     and old.status::text in ('waiting', 'called', 'in_progress')
     and (
       new.slot_start is distinct from old.slot_start
       or new.status::text not in ('waiting', 'called', 'in_progress')
     ) then
    insert into public.slot_releases (queue_id, slot_start)
    values (old.queue_id, old.slot_start)
    on conflict (queue_id, slot_start) where processed_at is null do nothing;
    perform pg_notify(
      'arrivio_slot_freed',
      json_build_object('queue_id', old.queue_id, 'slot_start', old.slot_start)::text
    );
  end if;
  return new;
end;
$$;

drop trigger if exists tickets_release_slot on public.tickets;
create trigger tickets_release_slot
  after update or delete on public.tickets
  for each row execute function public.notify_slot_release();
