-- Expand only: existing plans, subscriptions and payment amounts are preserved.
-- No row means the account must choose its usage region before paying.
create table public.account_regions (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  city text check (city is null or char_length(city) <= 120),
  source text not null check (source in ('gps', 'manual', 'ip')),
  updated_at timestamptz not null default now()
);

-- All access goes through authenticated backend routes. In particular, a
-- PostgREST client cannot bypass the account-region update and notification path.
alter table public.account_regions enable row level security;

alter table public.account_subscriptions add column paid_pricing jsonb;

alter table public.payment_intents
  add column pricing_base_amount numeric(10,2),
  add column pricing_coefficient numeric(5,4),
  add column billing_country_code text,
  add column pricing_version text,
  add constraint payment_intents_pricing_snapshot_check check (
    (pricing_version is null and pricing_base_amount is null
      and pricing_coefficient is null and billing_country_code is null)
    or
    (pricing_version is not null and pricing_base_amount is not null
      and pricing_base_amount > 0 and pricing_coefficient is not null
      and pricing_coefficient > 0 and pricing_coefficient <= 1
      and (billing_country_code is null or billing_country_code ~ '^[A-Z]{2}$')
      and plan_id is not null and queue_id is null)
  );

comment on table public.account_regions is
  'Last selected or detected usage region shared by Personal and Business. Country/city only; no street address or coordinates.';
comment on column public.account_subscriptions.paid_pricing is
  'Price and country of the current paid period, unchanged when the usage region changes. Free switches and gifts clear it.';
comment on column public.payment_intents.pricing_version is
  'Immutable subscription price policy snapshot. Legacy intents keep null and finalize at their original amount.';
