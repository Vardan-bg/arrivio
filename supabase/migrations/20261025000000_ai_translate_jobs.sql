-- AI translation: shared background job queue + per-translation state.
--
-- `ai_jobs` is the backend-only AI job queue (RLS on, no policies): one row per
-- unit of AI work (a translation locale, a locale file set, later a chat task).
-- The backend worker claims rows serially (attempts + provider fallback) so
-- requests to free AI tiers never stack under load.
--
-- The `*_translations` tables gain the AI/manual lifecycle columns:
--   ai_translated_at  when AI last produced this row's content
--   ai_model          provider:model that produced it (audit)
--   ai_content_hash   hash of the AI output; "manually edited after AI" is
--                     derived by comparing it with the current content hash,
--                     so an unchanged save never sets a manual marker
--   manual_edited_at  last manual save whose content differs from the AI output
--   field_hashes      (already present) hash of each canonical source value at
--                     AI time → a field whose source changed is "outdated"

create table if not exists public.ai_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  purpose text not null,
  status text not null default 'queued',
  input jsonb not null default '{}',
  result jsonb,
  error text,
  provider text,
  model text,
  usage jsonb,
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  constraint ai_jobs_status_check check (status in ('queued', 'running', 'done', 'failed')),
  constraint ai_jobs_purpose_check check (purpose <> '')
);

-- Claim path: oldest queued first.
create index if not exists ai_jobs_claim_idx
  on public.ai_jobs (created_at) where status = 'queued';
-- Quota path: per-account usage per purpose.
create index if not exists ai_jobs_user_idx
  on public.ai_jobs (user_id, purpose, created_at desc);

alter table public.ai_jobs enable row level security;

alter table public.organization_translations
  add column if not exists ai_translated_at timestamptz,
  add column if not exists ai_model text,
  add column if not exists ai_content_hash text,
  add column if not exists manual_edited_at timestamptz;

alter table public.queue_translations
  add column if not exists ai_translated_at timestamptz,
  add column if not exists ai_model text,
  add column if not exists ai_content_hash text,
  add column if not exists manual_edited_at timestamptz;
