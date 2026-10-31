-- Admin-controlled regional subscription pricing and discount codes.
--
-- Before this migration regional coefficients were compiled into the backend.
-- The tables below make bands, country assignment, fixed country/plan prices
-- and discount codes data, so they can be changed without a deploy. Every
-- change bumps `subscription_pricing_config.version`; checkout snapshots that
-- version and reconciliation refuses to capture a quote computed under a
-- different policy.
--
-- RLS is enabled with NO policies: all reads/writes go through backend routes.

create table if not exists public.subscription_pricing_config (
  id boolean primary key default true check (id),
  version text not null,
  updated_at timestamptz not null default now()
);

insert into public.subscription_pricing_config (id, version)
values (true, 'regional-2026-11-db-1')
on conflict (id) do nothing;

create table if not exists public.subscription_price_bands (
  id text primary key check (id ~ '^[a-z][a-z0-9_]{1,40}$'),
  label text not null check (char_length(label) between 1 and 80),
  coefficient numeric(5,4) not null check (coefficient > 0 and coefficient <= 1),
  is_default boolean not null default false,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);

create unique index if not exists subscription_price_bands_one_default_idx
  on public.subscription_price_bands ((is_default)) where is_default;

create table if not exists public.subscription_price_band_countries (
  country_code text primary key check (country_code ~ '^[A-Z]{2}$'),
  band_id text not null references public.subscription_price_bands(id) on delete restrict,
  updated_at timestamptz not null default now()
);

create table if not exists public.subscription_price_overrides (
  id uuid primary key default gen_random_uuid(),
  plan_id text not null references public.subscription_plans(id) on delete cascade,
  -- NULL means every country. A country-specific row wins over a global one.
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  amount numeric(10,2) not null check (amount > 0),
  label text check (label is null or char_length(label) <= 120),
  starts_at timestamptz,
  ends_at timestamptz,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create index if not exists subscription_price_overrides_lookup_idx
  on public.subscription_price_overrides (plan_id, country_code, enabled, starts_at, ends_at);

create table if not exists public.subscription_discounts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code) and code ~ '^[A-Z0-9_-]{2,40}$'),
  label text check (label is null or char_length(label) <= 120),
  kind text not null check (kind in ('percent', 'amount')),
  -- Percent is 1..99 so a discounted subscription always has a positive charge.
  value numeric(10,2) not null check (value > 0),
  plan_id text references public.subscription_plans(id) on delete cascade,
  subscription_kind text check (subscription_kind in ('owner', 'consumer')),
  country_codes text[] not null default '{}',
  starts_at timestamptz,
  ends_at timestamptz,
  max_redemptions integer check (max_redemptions is null or max_redemptions > 0),
  max_per_account integer not null default 1 check (max_per_account > 0),
  first_purchase_only boolean not null default true,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at),
  check (kind <> 'percent' or (value >= 1 and value < 100))
);

create index if not exists subscription_discounts_active_idx
  on public.subscription_discounts (enabled, starts_at, ends_at);

create table if not exists public.subscription_discount_redemptions (
  id uuid primary key default gen_random_uuid(),
  discount_id uuid not null references public.subscription_discounts(id) on delete restrict,
  owner_id uuid references public.profiles(id) on delete set null,
  payment_intent_id uuid references public.payment_intents(id) on delete set null,
  code text not null,
  amount numeric(10,2) not null check (amount >= 0),
  currency text not null default 'USD' check (currency = 'USD'),
  status text not null default 'reserved' check (status in ('reserved', 'completed', 'released')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create unique index if not exists subscription_discount_redemptions_intent_idx
  on public.subscription_discount_redemptions (discount_id, payment_intent_id)
  where payment_intent_id is not null;

create index if not exists subscription_discount_redemptions_owner_idx
  on public.subscription_discount_redemptions (discount_id, owner_id, status, created_at desc);

create index if not exists subscription_discount_redemptions_count_idx
  on public.subscription_discount_redemptions (discount_id, status, created_at)
  where status in ('reserved', 'completed');

alter table public.payment_intents
  add column if not exists pricing_list_amount numeric(10,2),
  add column if not exists pricing_source text
    check (pricing_source is null or pricing_source in ('standard', 'band', 'override')),
  add column if not exists discount_id uuid references public.subscription_discounts(id) on delete set null,
  add column if not exists discount_code text,
  add column if not exists discount_amount numeric(10,2);

alter table public.payment_intents
  -- `discount_id` may become NULL when an admin deletes an unused discount;
  -- the code/amount snapshot stays so the financial record remains readable.
  add constraint payment_intents_discount_snapshot_check check (
    (discount_code is null and discount_amount is null)
    or
    (discount_code is not null and discount_amount is not null and discount_amount >= 0
      and pricing_list_amount is not null and amount <= pricing_list_amount)
  ),
  add constraint payment_intents_list_amount_check check (
    pricing_list_amount is null or pricing_list_amount > 0
  );

alter table public.subscription_pricing_config enable row level security;
alter table public.subscription_price_bands enable row level security;
alter table public.subscription_price_band_countries enable row level security;
alter table public.subscription_price_overrides enable row level security;
alter table public.subscription_discounts enable row level security;
alter table public.subscription_discount_redemptions enable row level security;

-- Seed the income-band policy (World Bank FY27 income groups, reviewed
-- 2026-10-29). Unassigned countries use the default band.
insert into public.subscription_price_bands (id, label, coefficient, is_default, sort_order)
values
  ('standard', 'Standard', 1.0000, true, 0),
  ('upper_middle', 'Upper-middle income', 0.7000, false, 1),
  ('lower_middle', 'Lower-middle income', 0.5000, false, 2),
  ('low', 'Low income', 0.3500, false, 3)
on conflict (id) do nothing;

insert into public.subscription_price_band_countries (country_code, band_id)
select code, 'low' from unnest(array[
  'AF','BF','BI','CF','TD','CD','ER','ET','GM','GW','KP','LR','MG','MW','ML','MZ',
  'NE','RW','SL','SO','SS','SD','SY','UG','YE'
]) as code
on conflict (country_code) do nothing;

insert into public.subscription_price_band_countries (country_code, band_id)
select code, 'lower_middle' from unnest(array[
  'AO','BD','BJ','BT','BO','KH','CM','KM','CG','CI','DJ','EG','SZ','GH','GN','HT',
  'HN','IN','KE','KI','KG','LA','LB','LS','MR','MA','MM','NA','NP','NI','NG','PK',
  'PG','ST','SN','SB','TJ','TZ','TL','TG','TN','UZ','VU','VE','PS','ZM','ZW'
]) as code
on conflict (country_code) do nothing;

insert into public.subscription_price_band_countries (country_code, band_id)
select code, 'upper_middle' from unnest(array[
  'AL','DZ','AR','AM','AZ','BY','BZ','BA','BW','BR','CV','CN','CO','CU','DM','DO',
  'EC','SV','GQ','FJ','GA','GE','GD','GT','ID','IR','IQ','JM','JO','KZ','XK','LY',
  'MY','MV','MH','MU','MX','FM','MD','MN','ME','MK','PY','PE','PH','WS','RS','ZA',
  'LK','LC','VC','SR','TH','TO','TR','TM','TV','UA','VN'
]) as code
on conflict (country_code) do nothing;

create or replace function public.bump_subscription_pricing_version()
returns trigger
language plpgsql
as $$
begin
  update public.subscription_pricing_config
  set version = 'db-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'),
      updated_at = now()
  where id;
  return null;
end;
$$;

drop trigger if exists subscription_price_bands_bump on public.subscription_price_bands;
create trigger subscription_price_bands_bump
  after insert or update or delete on public.subscription_price_bands
  for each statement execute function public.bump_subscription_pricing_version();

drop trigger if exists subscription_price_band_countries_bump on public.subscription_price_band_countries;
create trigger subscription_price_band_countries_bump
  after insert or update or delete on public.subscription_price_band_countries
  for each statement execute function public.bump_subscription_pricing_version();

drop trigger if exists subscription_price_overrides_bump on public.subscription_price_overrides;
create trigger subscription_price_overrides_bump
  after insert or update or delete on public.subscription_price_overrides
  for each statement execute function public.bump_subscription_pricing_version();

drop trigger if exists subscription_discounts_bump on public.subscription_discounts;
create trigger subscription_discounts_bump
  after insert or update or delete on public.subscription_discounts
  for each statement execute function public.bump_subscription_pricing_version();

drop trigger if exists subscription_plans_price_bump on public.subscription_plans;
create trigger subscription_plans_price_bump
  after update of price_monthly on public.subscription_plans
  for each statement execute function public.bump_subscription_pricing_version();

comment on table public.subscription_pricing_config is
  'Single-row price policy version. Any band/country/override/discount change bumps it through a trigger.';
comment on table public.subscription_discounts is
  'Admin-managed checkout discounts. One code per purchase; never combined.';
comment on table public.subscription_discount_redemptions is
  'Reserved at checkout start and completed when the payment is finalized.';
