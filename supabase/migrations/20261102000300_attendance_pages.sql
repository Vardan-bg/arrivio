-- Drafts and historical revisions never appear on the anonymous data plane.
create table public.attendance_pages (
  queue_id uuid primary key references public.queues(id) on delete cascade,
  draft jsonb not null check (jsonb_typeof(draft) = 'object' and octet_length(draft::text) <= 65536),
  draft_revision integer not null check (draft_revision > 0),
  updated_at timestamptz not null default now()
);
create table public.attendance_page_revisions (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references public.queues(id) on delete cascade,
  revision integer not null check (revision > 0),
  document jsonb not null check (jsonb_typeof(document) = 'object' and octet_length(document::text) <= 65536),
  published_by uuid references public.profiles(id) on delete set null,
  published_at timestamptz not null default now(),
  unique (queue_id, revision)
);
-- A deliberate public projection, containing only the currently published design.
-- Keeping this separate permits invoker/RLS-safe PostgREST reads without granting
-- SELECT on drafts or old revisions. Personal RSVP state never enters a document.
create table public.attendance_page_publications (
  queue_id uuid primary key references public.queues(id) on delete cascade,
  revision integer not null,
  document jsonb not null,
  published_at timestamptz not null,
  foreign key (queue_id, revision) references public.attendance_page_revisions(queue_id, revision) on delete cascade
);
alter table public.attendance_pages enable row level security;
alter table public.attendance_page_revisions enable row level security;
alter table public.attendance_page_publications enable row level security;
create policy attendance_page_public_read on public.attendance_page_publications for select
  using (exists (select 1 from public.queues q where q.id = queue_id and q.mode = 'attendance' and q.status = 'active'));
grant select on public.attendance_page_publications to anon, authenticated;
revoke all on public.attendance_pages, public.attendance_page_revisions from anon, authenticated;
revoke insert, update, delete on public.attendance_page_publications from anon, authenticated;
notify pgrst, 'reload schema';
