alter table public.account_billing_countries drop constraint account_billing_countries_source_check;
alter table public.account_billing_countries add constraint account_billing_countries_source_check
  check (source in ('ameria', 'mock', 'admin'));
create table public.account_billing_country_changes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null,
  previous_country_code text,
  previous_source text,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  changed_at timestamptz not null default now()
);
alter table public.account_billing_country_changes enable row level security;
create index account_billing_country_changes_owner_idx on public.account_billing_country_changes(owner_id,changed_at desc);
comment on table public.account_billing_country_changes is 'Backend-only admin corrections; no payment credentials. Preserve audit when accounts are deleted.';
comment on table public.account_billing_countries is 'Payment country from a verified bank payment, dev mock, or audited platform-admin correction. No customer self-service updates.';
-- Rollback retains audit and country rows. Reconcile admin-sourced rows before
-- reverting to application code that does not understand admin corrections.
