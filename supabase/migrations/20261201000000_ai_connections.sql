-- Central AI/translator credentials. Before initialization the backend keeps
-- using the env values, so existing deployments are unchanged. `initialized_at`
-- marks the moment the admin imports (or starts empty) the managed set: after
-- that, the table is authoritative and env keys are no longer read.
create table public.ai_connections (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('ai', 'text')),
  provider text not null,
  api_key_encrypted text,
  base_url text,
  model text,
  chat_model text,
  account_id text,
  region text,
  tiers jsonb,
  enabled boolean not null default true,
  priority integer not null default 0,
  chat_priority integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, provider)
);

create index ai_connections_order_idx on public.ai_connections (kind, priority, provider);

alter table public.ai_connections enable row level security;

create table public.ai_config (
  id boolean primary key default true check (id),
  initialized_at timestamptz,
  updated_at timestamptz not null default now()
);

insert into public.ai_config (id) values (true) on conflict do nothing;

alter table public.ai_config enable row level security;
