begin;
alter table public.discovery_publications add column last_action text not null default 'publish' check(last_action in ('publish','rollback'));
create table public.discovery_channel_checks (
  publication_id uuid not null references public.discovery_publications(id) on delete cascade,
  provider_id text not null,
  checked_at timestamptz not null default now(),
  access text not null check(access in ('sample_ok','sample_failed')),
  targets int not null,
  method text not null default 'simulated-user-agent' check(method='simulated-user-agent'),
  primary key(publication_id,provider_id)
);
alter table public.discovery_channel_checks enable row level security;
revoke all on public.discovery_channel_checks from public,anon,authenticated;
grant all on public.discovery_channel_checks to service_role;
commit;
