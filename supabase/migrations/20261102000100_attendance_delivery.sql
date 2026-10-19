-- Attendance uses the shared outbox, including guests. Domain triggers make
-- the delivery intent atomic with RSVP/schedule changes, even after a crash.
alter table public.attendance_registrations
  add column guest_locale text not null default 'en',
  add column manage_token_encrypted text,
  add column message_version integer not null default 1;
alter table public.attendance_occurrences
  add column message_version integer not null default 1,
  add column delivery_scope text not null default 'default',
  add column reminder_offsets_minutes integer[] not null default array[1440, 60],
  add constraint attendance_reminder_offsets_valid check (
    cardinality(reminder_offsets_minutes) <= 4
    and 0 < all(reminder_offsets_minutes)
    and 43200 >= all(reminder_offsets_minutes)
    and array_position(reminder_offsets_minutes, null) is null
  );

alter table public.notifications
  alter column user_id drop not null,
  add column recipient_email text,
  add column recipient_locale text,
  add column attendance_registration_id uuid references public.attendance_registrations(id) on delete cascade,
  add column attendance_occurrence_id uuid references public.attendance_occurrences(id) on delete cascade,
  add column occurrence_version integer,
  add column registration_version integer,
  add column scheduled_at timestamptz not null default now(),
  add column next_attempt_at timestamptz,
  add column attempts integer not null default 0,
  add column claim_token uuid,
  add column claimed_at timestamptz,
  add column payload_encrypted text,
  add column delivery_started_at timestamptz,
  add column delivery_scope text not null default 'default',
  add constraint notifications_recipient_required check (
    user_id is not null or (
      attendance_registration_id is not null and recipient_email is not null and channel = 'email'
    )
  );
alter table public.notifications drop constraint notifications_status_check;
alter table public.notifications add constraint notifications_status_check check (
  status in ('pending', 'scheduled', 'sending', 'sent', 'failed', 'skipped', 'suppressed', 'cancelled')
);
create index notifications_attendance_due_idx on public.notifications
  (scheduled_at, next_attempt_at) where attendance_registration_id is not null
  and status in ('scheduled', 'sending', 'failed', 'suppressed');

create function public.enqueue_attendance_notice(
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
  where r.id = p_registration and (r.user_id is not null or r.guest_email is not null)
  on conflict (dedupe_key) do nothing;
end;
$$;

create function public.enqueue_attendance_reminders(p_registration uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare item record;
begin
  for item in
    select ao.starts_at - make_interval(mins => offsets.minutes) as due, offsets.minutes
    from attendance_registrations r join attendance_occurrences ao on ao.id = r.occurrence_id
    cross join lateral unnest(ao.reminder_offsets_minutes) as offsets(minutes)
    where r.id = p_registration and r.rsvp_status = 'going' and ao.status = 'active'
      and ao.starts_at - make_interval(mins => offsets.minutes) > now()
  loop
    perform enqueue_attendance_notice(p_registration, 'attendance_reminder', item.due,
      item.minutes::text, jsonb_build_object('offset', item.minutes));
  end loop;
end;
$$;

create function public.attendance_registration_delivery_version()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.rsvp_status is distinct from old.rsvp_status
     or new.qr_secret_hash is distinct from old.qr_secret_hash
     or new.guest_email is distinct from old.guest_email then
    new.message_version := old.message_version + 1;
  end if;
  return new;
end;
$$;
create trigger attendance_registration_delivery_version before update on public.attendance_registrations
for each row execute function public.attendance_registration_delivery_version();

create function public.attendance_registration_delivery()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare kind text := 'attendance_confirmation';
begin
  if tg_op = 'UPDATE' then
    if new.message_version = old.message_version then return new; end if;
    update notifications set status = 'cancelled', sent_error = 'registration_changed'
      where attendance_registration_id = new.id and status in ('scheduled','failed','suppressed','sending');
    if old.rsvp_status = 'waitlisted' and new.rsvp_status = 'going' then kind := 'waitlist_promoted'; end if;
  end if;
  if new.rsvp_status in ('going', 'maybe', 'waitlisted') then
    perform enqueue_attendance_notice(new.id, kind);
    perform enqueue_attendance_reminders(new.id);
  end if;
  return new;
end;
$$;
create trigger attendance_registration_delivery after insert or update on public.attendance_registrations
for each row execute function public.attendance_registration_delivery();

create function public.attendance_occurrence_delivery_version()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if (new.starts_at, new.ends_at, new.timezone, new.status, new.reminder_offsets_minutes)
     is distinct from (old.starts_at, old.ends_at, old.timezone, old.status, old.reminder_offsets_minutes) then
    new.message_version := old.message_version + 1;
  end if;
  return new;
end;
$$;
create trigger attendance_occurrence_delivery_version before update on public.attendance_occurrences
for each row execute function public.attendance_occurrence_delivery_version();

create function public.attendance_occurrence_delivery()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare attendee record; kind text;
begin
  if new.message_version = old.message_version then return new; end if;
  kind := case when new.status = 'cancelled' then 'occurrence_cancelled'
    when (new.starts_at, new.ends_at, new.timezone) is distinct from (old.starts_at, old.ends_at, old.timezone)
    then 'occurrence_updated' else null end;
  update notifications set status = 'cancelled', sent_error = 'occurrence_changed'
    where attendance_occurrence_id = new.id and status in ('scheduled','failed','suppressed','sending')
      and (kind is not null or type = 'attendance_reminder');
  for attendee in select id from attendance_registrations
    where occurrence_id = new.id and rsvp_status in ('going','maybe','waitlisted')
  loop
    if kind is not null then
      perform enqueue_attendance_notice(attendee.id, kind, now(), '',
        jsonb_build_object('previousStartsAt', old.starts_at, 'previousTimezone', old.timezone));
    end if;
    if new.status = 'active' then perform enqueue_attendance_reminders(attendee.id); end if;
  end loop;
  return new;
end;
$$;
create trigger attendance_occurrence_delivery after update on public.attendance_occurrences
for each row execute function public.attendance_occurrence_delivery();

-- Trigger helpers are backend-only, not callable RPCs for arbitrary recipients.
revoke all on function public.enqueue_attendance_notice(uuid,text,timestamptz,text,jsonb) from public, anon, authenticated;
revoke all on function public.enqueue_attendance_reminders(uuid) from public, anon, authenticated;
revoke all on function public.attendance_registration_delivery_version() from public, anon, authenticated;
revoke all on function public.attendance_registration_delivery() from public, anon, authenticated;
revoke all on function public.attendance_occurrence_delivery_version() from public, anon, authenticated;
revoke all on function public.attendance_occurrence_delivery() from public, anon, authenticated;

-- Existing future registrations get future reminder jobs, never retroactive confirmations.
do $$ declare attendee record; begin
  for attendee in select r.id from public.attendance_registrations r
    join public.attendance_occurrences ao on ao.id = r.occurrence_id
    where r.rsvp_status = 'going' and ao.status = 'active' and ao.starts_at > now()
  loop perform public.enqueue_attendance_reminders(attendee.id); end loop;
end $$;
