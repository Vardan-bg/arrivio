-- Opaque, revocable device credentials never become account/PostgREST JWTs.
create table public.queue_device_pairings (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  secret_hash text not null unique,
  scope text not null check (scope in ('terminal', 'display')),
  queue_id uuid references public.queues(id) on delete cascade,
  approved_by uuid references public.profiles(id) on delete cascade,
  approved_token_version integer,
  name text,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create table public.queue_device_sessions (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references public.queues(id) on delete cascade,
  approved_by uuid not null references public.profiles(id) on delete cascade,
  token_version integer not null,
  secret_hash text not null unique,
  scope text not null check (scope in ('terminal', 'display')),
  name text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  last_seen_at timestamptz,
  revoked_at timestamptz
);
alter table public.queue_device_pairings enable row level security;
alter table public.queue_device_sessions enable row level security;
revoke all on public.queue_device_pairings, public.queue_device_sessions from anon, authenticated;
create index on public.queue_device_sessions(queue_id);
create table public.queue_device_operations (
  session_id uuid not null references public.queue_device_sessions(id) on delete cascade,
  operation_key text not null,
  service_id uuid not null,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  primary key(session_id, operation_key)
);
alter table public.queue_device_operations enable row level security;
revoke all on public.queue_device_operations from anon, authenticated;
insert into public.static_route_indexing(route_id) values ('static:/how-it-works') on conflict do nothing;
