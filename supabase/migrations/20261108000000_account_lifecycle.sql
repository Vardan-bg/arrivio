-- Account lifecycle: registration consent audit, password reset/change, and
-- self-service account deletion.
--
-- Everything here is backend-only. RLS is enabled with no policies, matching
-- notifications / payment_intents / email_log: PostgREST can never read reset
-- tokens, consent rows or deletion audit data directly.

-- Session invalidation. Tokens signed before this migration omit `ver` and are
-- treated as version 0, so existing sessions keep working. A password reset or
-- change increments the version; requireAuth rejects older tokens.
alter table public.profiles
  add column if not exists token_version integer not null default 0;

create table if not exists public.account_consents (
  id uuid primary key default gen_random_uuid(),
  -- Kept after account deletion as a policy-acceptance audit record, but the
  -- account reference is blanked and only a one-way email hash remains.
  user_id uuid references public.profiles(id) on delete set null,
  email_hash text not null,
  kind text not null check (kind in ('terms', 'privacy')),
  version text not null check (char_length(version) between 1 and 80),
  context text not null default 'signup' check (context in ('signup', 'settings')),
  accepted_at timestamptz not null default now()
);

create index if not exists account_consents_user_idx
  on public.account_consents (user_id, accepted_at desc);

create table if not exists public.password_reset_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- Only the SHA-256 digest is stored; the raw token exists solely in the email.
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists password_reset_tokens_user_idx
  on public.password_reset_tokens (user_id, created_at desc);

create index if not exists password_reset_tokens_active_idx
  on public.password_reset_tokens (token_hash, expires_at)
  where used_at is null;

create table if not exists public.account_deletions (
  id uuid primary key default gen_random_uuid(),
  -- Deliberately no FK: the audit row survives the account it describes.
  user_id uuid,
  email_hash text not null,
  had_organization boolean not null default false,
  had_paid_subscription boolean not null default false,
  completed_at timestamptz not null default now()
);

create index if not exists account_deletions_completed_idx
  on public.account_deletions (completed_at desc);

alter table public.account_consents enable row level security;
alter table public.password_reset_tokens enable row level security;
alter table public.account_deletions enable row level security;

comment on table public.account_consents is
  'Policy acceptance audit. Backend-only; email_hash is sha256(normalized email), never the address.';
comment on table public.password_reset_tokens is
  'Single-use password reset tokens, stored only as SHA-256 hashes. Backend-only.';
comment on table public.account_deletions is
  'Minimal self-service deletion audit (no email address, no profile data). Backend-only.';
