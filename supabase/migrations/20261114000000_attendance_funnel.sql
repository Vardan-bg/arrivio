-- N8 funnel instrumentation: anonymous, session-deduplicated page views and
-- registration starts. Registrations and attendance stay authoritative in
-- attendance_registrations; these rows are a client-side organizer aid.
create table public.attendance_funnel_events (
  id uuid primary key default gen_random_uuid(),
  occurrence_id uuid not null references public.attendance_occurrences(id) on delete cascade,
  step text not null check (step in ('view', 'start')),
  session_hash text not null check (char_length(session_hash) = 64),
  authenticated boolean not null default false,
  locale text check (locale is null or char_length(locale) <= 12),
  source text not null default 'event_page' check (source in ('event_page', 'embed')),
  created_at timestamptz not null default now(),
  unique (occurrence_id, step, session_hash)
);
create index attendance_funnel_events_occurrence_idx
  on public.attendance_funnel_events (occurrence_id, created_at desc);
alter table public.attendance_funnel_events enable row level security;
revoke all on public.attendance_funnel_events from anon, authenticated;
notify pgrst, 'reload schema';
