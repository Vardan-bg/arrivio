-- Expand only. Selected locations and historical price snapshots are not evidence
-- of a bank country; do not backfill from them or change paid access.
create table public.account_billing_countries (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  source text not null check (source in ('ameria', 'mock')),
  payment_intent_id uuid references public.payment_intents(id) on delete set null,
  verified_at timestamptz not null default now()
);
alter table public.account_billing_countries enable row level security;
comment on table public.account_billing_countries is
  'First server-verified issuer country, shared by both subscription kinds. Backend-only; no self-service update. Mock rows are development-only.';
comment on table public.account_regions is
  'User-selected location for discovery, maps and recommendations. Does not determine subscription prices.';
