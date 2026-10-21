-- One-time welcome gift: three days after the account first enters the app it
-- receives the highest plan of its product kind for 50 days. Rows are created
-- lazily by the backend on app entry (`syncSubscriptionPromotions`) and are
-- backend-only: the app reads them through `/api/account/promo`, never
-- PostgREST, so RLS is enabled with no policies (same as account_subscriptions).

create table if not exists public.subscription_promotions (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('owner', 'consumer')),
  plan_id text not null references public.subscription_plans(id) on delete cascade,
  grant_at timestamptz not null,
  granted_at timestamptz,
  expires_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, kind)
);

alter table public.subscription_promotions enable row level security;

comment on table public.subscription_promotions is
  'Backend-only tracking for the delayed 50-day highest-plan welcome gift.';
comment on column public.subscription_promotions.grant_at is
  'First app entry + 3 days; the gift activates on the first entry at/after it.';
comment on column public.subscription_promotions.cancelled_at is
  'Set when the account already has a paid plan for this kind, so no gift is due.';
