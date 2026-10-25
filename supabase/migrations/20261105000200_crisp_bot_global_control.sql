-- Additive workspace-wide reply control. Missing rows retain the existing behavior.
create table public.crisp_bot_settings (
  website_id text primary key,
  enabled boolean not null default true,
  revision bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.crisp_bot_settings enable row level security;
revoke all on public.crisp_bot_settings from anon, authenticated;
