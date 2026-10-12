-- AI job scopes: workers only claim jobs in their own scope, so a dev backend
-- and a test run can share one database without stealing each other's jobs.
-- Production replicas share the default scope ("default" / unset JOB_SCOPE)
-- and the atomic claim (for update skip locked) still guarantees one worker
-- per job across replicas.

alter table public.ai_jobs add column if not exists scope text not null default 'default';

drop index if exists public.ai_jobs_claim_idx;
create index if not exists ai_jobs_claim_idx
  on public.ai_jobs (scope, created_at) where status = 'queued';
