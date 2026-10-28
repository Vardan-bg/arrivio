-- Additive transition from publication limits to bounded, batched discovery attempts.
alter table public.editorial_settings
  add column attempts_per_day integer not null default 2 check (attempts_per_day between 1 and 100),
  add column auto_pace boolean not null default true,
  add column indexing_enabled boolean not null default true;
alter table public.editorial_sources add column language_code text,
  add column allow_country_fallback boolean not null default true;
alter table public.editorial_sources drop constraint editorial_sources_kind_check;
alter table public.editorial_sources add constraint editorial_sources_kind_check check(kind in ('jsonld','wikidata','html','rss'));
alter table public.editorial_events add column is_indexable boolean not null default true;
grant select(is_indexable) on public.editorial_events to anon,authenticated;
create table public.editorial_cycles (
  id uuid primary key default gen_random_uuid(), scope text not null,
  starts_on date not null, ends_on date not null, created_at timestamptz not null default now(),
  unique(scope,starts_on), check(ends_on>starts_on)
);
alter table public.editorial_events add column cycle_id uuid references public.editorial_cycles(id);
alter table public.editorial_runs add column cycle_id uuid references public.editorial_cycles(id),
  add column language_code text, add column accepted_count integer not null default 0;
create table public.editorial_source_scores (
  scope text not null, source_id uuid not null references public.editorial_sources(id) on delete cascade,
  country_code text not null references public.editorial_countries(code), language_code text not null,
  score integer not null default 0 check(score between -20 and 20),
  successes integer not null default 0, failures integer not null default 0,
  last_attempted_at timestamptz, primary key(scope,source_id,country_code,language_code)
);
create table public.editorial_country_attempts (
  scope text not null, cycle_id uuid not null references public.editorial_cycles(id),
  country_code text not null references public.editorial_countries(code),language_code text not null,
  last_attempted_at timestamptz not null default now(),primary key(scope,cycle_id,country_code,language_code)
);
create table public.editorial_decisions (
  id uuid primary key default gen_random_uuid(),scope text not null,
  run_id uuid references public.editorial_runs(id) on delete set null,
  country_code text not null,language_code text not null default 'en',
  facts jsonb not null, outcome text not null, reason text not null,
  matched_event_id uuid references public.editorial_events(id) on delete set null,
  event_id uuid references public.editorial_events(id) on delete set null,
  evidence jsonb not null default '{}',created_at timestamptz not null default now()
);
create index editorial_decisions_recent on public.editorial_decisions(scope,created_at desc);
alter table public.editorial_cycles enable row level security;
alter table public.editorial_source_scores enable row level security;
alter table public.editorial_country_attempts enable row level security;
alter table public.editorial_decisions enable row level security;
revoke all on public.editorial_cycles,public.editorial_source_scores,public.editorial_country_attempts,public.editorial_decisions from anon,authenticated;
-- Existing publications become the initial window's history; no text/facts/status change.
insert into public.editorial_cycles(scope,starts_on,ends_on)
select scope,(now() at time zone 'UTC')::date,((now() at time zone 'UTC')::date+interval '6 months')::date from editorial_settings;
update public.editorial_events e set cycle_id=c.id from public.editorial_cycles c where e.scope=c.scope and e.facts->>'start'>=c.starts_on::text and e.facts->>'start'<c.ends_on::text;
notify pgrst,'reload schema';
