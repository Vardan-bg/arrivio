-- Social sign-in (Google, Apple, Telegram, LinkedIn).
--
-- The app owns its authentication (Fastify signs the HS256 session token), so
-- provider identities live in our own table instead of GoTrue's `auth.identities`
-- (which expects encrypted provider tokens written by GoTrue itself).
--
-- All three tables are backend-only: RLS enabled with NO policies, like
-- `payment_intents` / `notifications`. PostgREST therefore cannot read or write
-- them; the API connects with the service role and enforces authorization.

create table if not exists public.auth_oauth_identities (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    provider text not null,
    provider_user_id text not null,
    email text,
    email_verified boolean not null default false,
    display_name text,
    avatar_url text,
    locale text,
    created_at timestamp with time zone not null default now(),
    last_sign_in_at timestamp with time zone not null default now(),
    constraint auth_oauth_identities_provider_check
        check (provider in ('google', 'apple', 'telegram', 'linkedin'))
);

comment on table public.auth_oauth_identities is
    'External sign-in identities. One row per (provider, provider subject).';

create unique index if not exists auth_oauth_identities_provider_uidx
    on public.auth_oauth_identities (provider, provider_user_id);
create index if not exists auth_oauth_identities_user_idx
    on public.auth_oauth_identities (user_id);

alter table public.auth_oauth_identities enable row level security;

-- One-time OAuth state (CSRF + PKCE verifier + nonce + post-login destination).
-- The raw state exists only in the provider round-trip URL; we store its hash.
create table if not exists public.oauth_login_states (
    state_hash text primary key,
    provider text not null,
    code_verifier text,
    nonce text,
    redirect_path text,
    platform text not null default 'web',
    locale text not null default 'en',
    terms_version text,
    privacy_version text,
    expires_at timestamp with time zone not null,
    created_at timestamp with time zone not null default now(),
    constraint oauth_login_states_provider_check
        check (provider in ('google', 'apple', 'telegram', 'linkedin')),
    constraint oauth_login_states_platform_check
        check (platform in ('web', 'native'))
);

create index if not exists oauth_login_states_expiry_idx
    on public.oauth_login_states (expires_at);

alter table public.oauth_login_states enable row level security;

-- One-time exchange codes: the provider callback redirects with a short code,
-- never with the session token (URLs end up in history, logs and referrers).
create table if not exists public.oauth_login_codes (
    code_hash text primary key,
    user_id uuid not null references auth.users(id) on delete cascade,
    redirect_path text,
    platform text not null default 'web',
    locale text not null default 'en',
    expires_at timestamp with time zone not null,
    used_at timestamp with time zone,
    created_at timestamp with time zone not null default now(),
    constraint oauth_login_codes_platform_check check (platform in ('web', 'native'))
);

create index if not exists oauth_login_codes_user_idx
    on public.oauth_login_codes (user_id);
create index if not exists oauth_login_codes_expiry_idx
    on public.oauth_login_codes (expires_at);

alter table public.oauth_login_codes enable row level security;
