create extension if not exists "pgcrypto";

create table attendance_occurrences (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references queues (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null default 'UTC',
  capacity integer,
  registration_open_at timestamptz,
  registration_close_at timestamptz,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint attendance_occurrences_time_range check (ends_at > starts_at),
  constraint attendance_occurrences_capacity_positive check (capacity is null or capacity > 0),
  constraint attendance_occurrences_status_valid check (status in ('active', 'closed', 'cancelled')),
  constraint attendance_occurrences_registration_range check (
    registration_open_at is null
    or registration_close_at is null
    or registration_close_at > registration_open_at
  )
);

create index attendance_occurrences_queue_id_idx on attendance_occurrences (queue_id);
create index attendance_occurrences_starts_at_idx on attendance_occurrences (starts_at);
create index attendance_occurrences_status_idx on attendance_occurrences (status);
create index attendance_occurrences_queue_starts_idx on attendance_occurrences (queue_id, starts_at);

create trigger attendance_occurrences_set_updated_at
  before update on attendance_occurrences
  for each row execute function set_updated_at();

create table attendance_registrations (
  id uuid primary key default gen_random_uuid(),
  occurrence_id uuid not null references attendance_occurrences (id) on delete cascade,
  user_id uuid references profiles (id) on delete set null,
  guest_name text,
  guest_email text,
  guest_phone text,
  rsvp_status text not null default 'going',
  attendance_status text not null default 'not_checked_in',
  qr_secret_hash text not null,
  manage_token_hash text not null,
  recovery_code_hash text not null,
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint attendance_registrations_rsvp_status_valid check (
    rsvp_status in ('going', 'maybe', 'declined', 'waitlisted', 'cancelled')
  ),
  constraint attendance_registrations_attendance_status_valid check (
    attendance_status in ('not_checked_in', 'checked_in', 'checked_out', 'no_show')
  )
);

create index attendance_registrations_occurrence_idx on attendance_registrations (occurrence_id);
create index attendance_registrations_user_idx on attendance_registrations (user_id);
create index attendance_registrations_status_idx on attendance_registrations (occurrence_id, rsvp_status);
create unique index attendance_registrations_active_user_uidx
  on attendance_registrations (occurrence_id, user_id)
  where user_id is not null and rsvp_status in ('going', 'maybe', 'waitlisted');
create unique index attendance_registrations_active_guest_email_uidx
  on attendance_registrations (occurrence_id, lower(btrim(guest_email)))
  where user_id is null
    and guest_email is not null
    and rsvp_status in ('going', 'maybe', 'waitlisted');

create trigger attendance_registrations_set_updated_at
  before update on attendance_registrations
  for each row execute function set_updated_at();

create table attendance_checkin_events (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references attendance_registrations (id) on delete cascade,
  occurrence_id uuid not null references attendance_occurrences (id) on delete cascade,
  actor_id uuid references profiles (id) on delete set null,
  action text not null,
  method text not null,
  operation_id text not null unique default encode(gen_random_bytes(16), 'hex'),
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  constraint attendance_checkin_events_action_valid check (action in ('entry', 'undo', 'no_show')),
  constraint attendance_checkin_events_method_valid check (method in ('qr', 'manual'))
);

create index attendance_checkin_events_registration_idx on attendance_checkin_events (registration_id);
create index attendance_checkin_events_occurrence_idx on attendance_checkin_events (occurrence_id, occurred_at);

alter table attendance_occurrences enable row level security;
alter table attendance_registrations enable row level security;
alter table attendance_checkin_events enable row level security;

create or replace function public.notify_attendance_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  occurrence_id_value uuid;
  queue_id_value uuid;
begin
  if tg_table_name = 'attendance_occurrences' then
    occurrence_id_value := coalesce(new.id, old.id);
    queue_id_value := coalesce(new.queue_id, old.queue_id);
  elsif tg_table_name = 'attendance_registrations' then
    occurrence_id_value := coalesce(new.occurrence_id, old.occurrence_id);
    select queue_id into queue_id_value from attendance_occurrences where id = occurrence_id_value;
  else
    occurrence_id_value := coalesce(new.occurrence_id, old.occurrence_id);
    select queue_id into queue_id_value from attendance_occurrences where id = occurrence_id_value;
  end if;

  perform pg_notify(
    'arrivio_attendance_change',
    json_build_object(
      'occurrence_id', occurrence_id_value,
      'queue_id', queue_id_value,
      'table', tg_table_name,
      'event', tg_op
    )::text
  );
  return coalesce(new, old);
end;
$$;

create trigger attendance_occurrences_notify
after insert or update or delete on attendance_occurrences
for each row execute function public.notify_attendance_change();

create trigger attendance_registrations_notify
after insert or update or delete on attendance_registrations
for each row execute function public.notify_attendance_change();

create trigger attendance_checkin_events_notify
after insert on attendance_checkin_events
for each row execute function public.notify_attendance_change();
