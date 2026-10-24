-- Backend-only, durable controls for a single Crisp workspace. No account identity mapping.
create table public.crisp_bot_conversations (
  website_id text not null,
  session_id text not null,
  disabled boolean not null default false,
  reason text,
  revision bigint not null default 0,
  context jsonb not null default '{"locale":"en"}',
  pending_guide text,
  choices jsonb not null default '[]',
  latest_timestamp bigint not null default 0,
  resumed_at bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (website_id, session_id)
);
create table public.crisp_bot_events (
  event_key text primary key,
  website_id text not null,
  session_id text not null,
  revision bigint not null,
  payload text,
  status text not null default 'pending'
    check (status in ('pending','processing','sending','sent','done','suppressed','uncertain')),
  response text,
  fingerprint bigint unique,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  foreign key (website_id, session_id) references public.crisp_bot_conversations on delete cascade
);
create index crisp_bot_pending on public.crisp_bot_events(created_at) where status = 'pending';
create unique index crisp_bot_one_processing on public.crisp_bot_events(website_id, session_id)
  where status in ('processing','sending');
alter table public.crisp_bot_conversations enable row level security;
alter table public.crisp_bot_events enable row level security;
revoke all on public.crisp_bot_conversations, public.crisp_bot_events from anon, authenticated;
