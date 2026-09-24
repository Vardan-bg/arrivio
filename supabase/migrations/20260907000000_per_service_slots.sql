-- Per-service slot capacity + assignment-scoped freed slots.
--
-- Capacity is now per service (leaf assignment): one operator serves one slot
-- for one slot duration, so a service's capacity = the operators assigned to
-- that leaf. The queue-wide operator count is kept only as a fallback for
-- queues that have no service list at all.

-- 1. The old per-slot capacity column is superseded by the operator count.
alter table queues drop column if exists slot_capacity;

-- 2. Capacity of a service.
create or replace function public.get_assignment_operator_count(p_assignment_id uuid)
returns integer
language sql
stable
set search_path = public
as $$
  select count(distinct operator_id)::int
  from operator_assignments
  where assignment_id = p_assignment_id;
$$;

-- Denormalized so capacity / "is this service staffed" is an index read.
alter table queue_assignments add column if not exists operator_count integer not null default 0;

update queue_assignments qa
set operator_count = (
  select count(distinct operator_id) from operator_assignments oa where oa.assignment_id = qa.id
);

create or replace function public.sync_assignment_operator_count()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    update queue_assignments
    set operator_count = (select count(distinct operator_id) from operator_assignments where assignment_id = old.assignment_id)
    where id = old.assignment_id;
    return old;
  end if;
  update queue_assignments
  set operator_count = (select count(distinct operator_id) from operator_assignments where assignment_id = new.assignment_id)
  where id = new.assignment_id;
  if tg_op = 'UPDATE' and new.assignment_id is distinct from old.assignment_id then
    update queue_assignments
    set operator_count = (select count(distinct operator_id) from operator_assignments where assignment_id = old.assignment_id)
    where id = old.assignment_id;
  end if;
  return new;
end;
$$;

drop trigger if exists operator_assignments_sync_count on operator_assignments;
create trigger operator_assignments_sync_count
  after insert or update or delete on operator_assignments
  for each row execute function public.sync_assignment_operator_count();

-- 3. Per-service active-ticket counts.
create index if not exists tickets_active_assignment_slot_idx
  on tickets (queue_id, assignment_id, slot_start)
  where status in ('waiting'::ticket_status, 'called'::ticket_status, 'in_progress'::ticket_status);

-- 4. Assignment-scoped watches (one active per service) + fulfilment marker.
alter table slot_watches
  add column if not exists assignment_id uuid references queue_assignments (id) on delete cascade;
alter table slot_watches
  add column if not exists fulfilled_at timestamptz;

drop index if exists slot_watches_active_uidx;
create unique index if not exists slot_watches_active_uidx
  on slot_watches (queue_id, user_id, assignment_id) nulls not distinct
  where active;

-- 5. Assignment-scoped offers.
alter table slot_offers
  add column if not exists assignment_id uuid references queue_assignments (id) on delete cascade;
drop index if exists slot_offers_pending_uidx;
create unique index if not exists slot_offers_pending_uidx
  on slot_offers (queue_id, slot_start, assignment_id) nulls not distinct
  where status = 'pending';

-- 6. Assignment-scoped releases.
alter table slot_releases
  add column if not exists assignment_id uuid references queue_assignments (id) on delete cascade;
drop index if exists slot_releases_unprocessed_uidx;
create unique index if not exists slot_releases_unprocessed_uidx
  on slot_releases (queue_id, slot_start, assignment_id) nulls not distinct
  where processed_at is null;

-- 7. Release trigger carries the freed ticket's assignment.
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
      insert into slot_releases (queue_id, slot_start, assignment_id)
      values (old.queue_id, old.slot_start, old.assignment_id)
      on conflict (queue_id, slot_start, assignment_id) where processed_at is null do nothing;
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
       or new.assignment_id is distinct from old.assignment_id
     ) then
    insert into slot_releases (queue_id, slot_start, assignment_id)
    values (old.queue_id, old.slot_start, old.assignment_id)
    on conflict (queue_id, slot_start, assignment_id) where processed_at is null do nothing;
    perform pg_notify(
      'arrivio_slot_freed',
      json_build_object('queue_id', old.queue_id, 'slot_start', old.slot_start)::text
    );
  end if;
  return new;
end;
$$;
