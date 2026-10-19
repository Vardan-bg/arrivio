-- Private operational messages. Preview snapshots recipients without sending;
-- an explicit owner action atomically records the send and fills the outbox.
create table public.attendance_announcements (
  id uuid primary key default gen_random_uuid(),
  occurrence_id uuid not null references public.attendance_occurrences(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  subject text not null check (char_length(subject) between 1 and 200),
  message text not null check (char_length(message) between 1 and 4000),
  source_locale text not null,
  audience text[] not null check (cardinality(audience) between 1 and 3 and audience <@ array['going','maybe','waitlisted']::text[]),
  recipient_ids uuid[] not null,
  occurrence_version integer not null,
  created_at timestamptz not null default now(),
  queued_at timestamptz,
  recipient_count integer not null default 0 check (recipient_count >= 0)
);
create index attendance_announcements_occurrence_idx on public.attendance_announcements(occurrence_id, created_at desc);
alter table public.attendance_announcements enable row level security;
revoke all on public.attendance_announcements from anon, authenticated;
notify pgrst, 'reload schema';
