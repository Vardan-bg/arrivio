-- Private bearer tokens restore a signed-in account's Crisp history across devices.
-- Additive: a code rollback can leave this table intact to preserve existing histories.
create table public.support_chat_identities (
  user_id uuid not null references auth.users(id) on delete cascade,
  website_id text not null,
  token uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  primary key (user_id, website_id),
  unique (website_id, token)
);
alter table public.support_chat_identities enable row level security;
revoke all on public.support_chat_identities from anon, authenticated;
