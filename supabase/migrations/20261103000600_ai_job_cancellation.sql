-- Admin Stop for long-running AI jobs. The flag is checked between locale
-- chunks, so accepted strings stay in input.localeCheckpoint and a later start
-- (Ignore cache on) resumes instead of restarting the locale from zero.
alter table public.ai_jobs
  add column if not exists cancel_requested boolean not null default false;

alter table public.ai_jobs drop constraint if exists ai_jobs_status_check;
alter table public.ai_jobs add constraint ai_jobs_status_check
  check (status in ('queued', 'running', 'done', 'failed', 'cancelled'));
