-- N8 stage 2: CSV participant import. Imported rows are guest attendance records,
-- never accounts. The batch is the audit record: source, mapping, decisions and
-- per-row outcome. Import itself enqueues nothing; appointments and invitations
-- are explicit owner actions, so imported rows start with delivery suppressed.
create table public.attendance_import_batches (
  id uuid primary key default gen_random_uuid(),
  occurrence_id uuid not null references public.attendance_occurrences(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  source_name text not null check (char_length(source_name) between 1 and 200),
  mapping jsonb not null default '{}'::jsonb,
  duplicate_policy text not null check (duplicate_policy in ('skip', 'update')),
  default_rsvp_status text not null check (default_rsvp_status in ('going', 'maybe', 'waitlisted')),
  counts jsonb not null default '{}'::jsonb,
  rows jsonb not null default '[]'::jsonb,
  invited_at timestamptz,
  invitation_count integer not null default 0 check (invitation_count >= 0),
  created_at timestamptz not null default now(),
  committed_at timestamptz not null default now()
);
create index attendance_import_batches_occurrence_idx
  on public.attendance_import_batches (occurrence_id, created_at desc);
alter table public.attendance_import_batches enable row level security;
revoke all on public.attendance_import_batches from anon, authenticated;

alter table public.attendance_registrations
  add column external_id text check (external_id is null or char_length(external_id) <= 200),
  add column owner_note text check (owner_note is null or char_length(owner_note) <= 1000),
  add column country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  add column city text check (city is null or char_length(city) <= 120),
  add column import_batch_id uuid references public.attendance_import_batches(id) on delete set null,
  add column suppress_delivery boolean not null default false;

create unique index attendance_registrations_occurrence_external_idx
  on public.attendance_registrations (occurrence_id, external_id);
create index attendance_registrations_import_batch_idx
  on public.attendance_registrations (import_batch_id)
  where import_batch_id is not null;

-- The two enqueue helpers gain the same suppression guard, so an imported row
-- never produces a confirmation, reminder or change email by itself. The
-- explicit invitation path inserts its own outbox row instead.
create or replace function public.enqueue_attendance_notice(
  p_registration uuid, p_type text, p_due timestamptz default now(),
  p_suffix text default '', p_data jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into notifications (
    user_id, recipient_email, recipient_locale, type, channel, dedupe_key, data,
    attendance_registration_id, attendance_occurrence_id, occurrence_version,
    registration_version, scheduled_at, status, delivery_scope
  )
  select r.user_id, r.guest_email, coalesce(p.locale, r.guest_locale, 'en'), p_type,
    case when p_type <> 'attendance_confirmation' and r.user_id is not null and
      exists (select 1 from device_tokens d where d.user_id = r.user_id)
      then 'push' else 'email' end,
    p_type || ':' || ao.id || ':' || ao.message_version || ':' || r.id || ':' || r.message_version || ':' || p_suffix,
    p_data || jsonb_build_object('type', p_type, 'queueId', ao.queue_id, 'occurrenceId', ao.id),
    r.id, ao.id, ao.message_version, r.message_version, p_due, 'scheduled', ao.delivery_scope
  from attendance_registrations r
  join attendance_occurrences ao on ao.id = r.occurrence_id
  left join profiles p on p.id = r.user_id
  where r.id = p_registration and not r.suppress_delivery
    and (r.user_id is not null or r.guest_email is not null)
  on conflict (dedupe_key) do nothing;
end;
$$;

create or replace function public.enqueue_attendance_reminders(p_registration uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare item record;
begin
  for item in
    select ao.starts_at - make_interval(mins => offsets.minutes) as due, offsets.minutes
    from attendance_registrations r join attendance_occurrences ao on ao.id = r.occurrence_id
    cross join lateral unnest(ao.reminder_offsets_minutes) as offsets(minutes)
    where r.id = p_registration and not r.suppress_delivery
      and r.rsvp_status = 'going' and ao.status = 'active'
      and ao.starts_at - make_interval(mins => offsets.minutes) > now()
  loop
    perform enqueue_attendance_notice(p_registration, 'attendance_reminder', item.due,
      item.minutes::text, jsonb_build_object('offset', item.minutes));
  end loop;
end;
$$;

revoke all on function public.enqueue_attendance_notice(uuid,text,timestamptz,text,jsonb)
  from public, anon, authenticated;
revoke all on function public.enqueue_attendance_reminders(uuid)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
