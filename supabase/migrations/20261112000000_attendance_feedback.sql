-- N8: post-event feedback with a separate, revocable opt-in for future-event
-- invitations. Feedback is per checked-in registration and stays owner-only.
create table public.attendance_feedback (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null unique references public.attendance_registrations(id) on delete cascade,
  occurrence_id uuid not null references public.attendance_occurrences(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 1000),
  opt_in_future boolean not null default false,
  consent_at timestamptz,
  consent_updated_at timestamptz not null default now(),
  consent_source text check (consent_source is null or consent_source in ('guest_manage', 'account')),
  consent_policy_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint attendance_feedback_consent_required check (
    not opt_in_future or (consent_at is not null and consent_policy_version is not null)
  )
);
create index attendance_feedback_occurrence_idx
  on public.attendance_feedback (occurrence_id, created_at desc);
alter table public.attendance_feedback enable row level security;
revoke all on public.attendance_feedback from anon, authenticated;
notify pgrst, 'reload schema';
