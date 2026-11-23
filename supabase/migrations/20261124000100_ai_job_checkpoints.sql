-- Locale jobs used to keep the whole per-locale checkpoint inside
-- `ai_jobs.input.localeCheckpoint` and rewrite that multi-MB JSONB on every
-- chunk. On the live DB the update was the top statement by total time
-- (~2.1 s per call, 614 s over one run) and inflated the row to ~4 MB.
-- Store each locale's checkpoint as its own small row instead; the job input
-- keeps only the locale list, the provider choice and the source snapshot.
-- Cancellation becomes a durable column so the worker no longer detoasts the
-- whole input to read one boolean.
alter table public.ai_jobs
  add column if not exists cancel_requested boolean not null default false;

create table if not exists public.ai_job_checkpoints (
  job_id uuid not null references public.ai_jobs(id) on delete cascade,
  locale text not null,
  checkpoint jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (job_id, locale)
);

alter table public.ai_job_checkpoints enable row level security;
revoke all on public.ai_job_checkpoints from anon, authenticated;

-- Move the checkpoints of existing jobs (the failed locale run in production)
-- out of the fat input before it is trimmed below.
insert into public.ai_job_checkpoints (job_id, locale, checkpoint)
select j.id, e.key, e.value
from public.ai_jobs j
cross join lateral jsonb_each(
  coalesce(j.input -> 'localeCheckpoint' -> 'locales', '{}'::jsonb)
) as e(key, value)
where j.purpose = 'translate.locales'
  and jsonb_typeof(j.input -> 'localeCheckpoint' -> 'locales') = 'object'
  and jsonb_typeof(e.value) = 'object'
on conflict (job_id, locale) do nothing;

-- Keep the source snapshot at most once per job; drop the old checkpoint blob
-- and copy the legacy cancel flag into the new column.
update public.ai_jobs j
set input = (j.input - 'localeCheckpoint')
            || case
                 when jsonb_typeof(j.input -> 'localeCheckpoint' -> 'source') = 'object'
                 then jsonb_build_object('source', j.input -> 'localeCheckpoint' -> 'source')
                 else '{}'::jsonb
               end,
    cancel_requested = coalesce((j.input ->> 'cancelRequested')::boolean, false)
where j.purpose = 'translate.locales'
  and j.input is not null
  and (j.input ? 'localeCheckpoint' or j.input ? 'cancelRequested');

update public.ai_jobs
set input = input - 'cancelRequested'
where purpose = 'translate.locales'
  and input is not null
  and input ? 'cancelRequested';

-- The generated locale bodies already live in `language_resources`; the job
-- result only needs the completed codes (the admin UI uses Object.keys).
update public.ai_jobs j
set result = jsonb_set(
  j.result,
  '{files}',
  coalesce(
    (select jsonb_object_agg(k, true) from jsonb_object_keys(j.result -> 'files') as k),
    '{}'::jsonb
  )
)
where j.result ? 'files'
  and jsonb_typeof(j.result -> 'files') = 'object';

analyze public.ai_jobs;
analyze public.ai_job_checkpoints;
