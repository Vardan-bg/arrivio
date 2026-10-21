-- Admin-managed welcome-gift campaigns.
--
-- One campaign can be enabled per product kind. It decides the plan, the delay
-- before the gift activates on the next app entry, how long it lasts, and an
-- optional custom message. Pending promo rows reference the campaign, so
-- disabling/removing it stops gifts that have not been granted yet; already
-- granted gifts run to their own expiry.

create table if not exists public.subscription_promotion_campaigns (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  kind text not null check (kind in ('owner', 'consumer')),
  plan_id text not null references public.subscription_plans(id),
  delay_days integer not null default 3 check (delay_days between 0 and 365),
  duration_days integer not null default 50 check (duration_days between 1 and 3650),
  title text,
  body text,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscription_promotion_campaigns_label_len
    check (char_length(label) between 1 and 120),
  constraint subscription_promotion_campaigns_title_len
    check (title is null or char_length(title) <= 200),
  constraint subscription_promotion_campaigns_body_len
    check (body is null or char_length(body) <= 1000)
);

-- At most one live campaign per kind; switching is an explicit admin action.
create unique index if not exists subscription_promotion_campaigns_active_kind_idx
  on public.subscription_promotion_campaigns (kind)
  where enabled;

alter table public.subscription_promotion_campaigns enable row level security;

create trigger subscription_promotion_campaigns_set_updated_at
  before update on public.subscription_promotion_campaigns
  for each row execute function public.set_updated_at();

alter table public.subscription_promotions
  add column if not exists campaign_id uuid
  references public.subscription_promotion_campaigns(id) on delete set null;

create index if not exists subscription_promotions_campaign_idx
  on public.subscription_promotions (campaign_id);

comment on table public.subscription_promotion_campaigns is
  'Admin-managed definitions for the delayed welcome gift (backend-only writes, app reads via /api/account/promo).';
comment on column public.subscription_promotion_campaigns.delay_days is
  'Days from the first app entry until the gift activates on a later entry.';
comment on column public.subscription_promotion_campaigns.duration_days is
  'How long the granted plan stays active.';
comment on column public.subscription_promotion_campaigns.title is
  'Optional custom banner title; {{plan}} and {{count}} are interpolated.';
comment on column public.subscription_promotion_campaigns.body is
  'Optional custom banner body; {{plan}} and {{count}} are interpolated.';

-- Ship the requested default gift: 3-day wait, 50 free days, highest plan of
-- each product kind. Fixed ids keep the seed idempotent across local resets.
insert into public.subscription_promotion_campaigns
  (id, label, kind, plan_id, delay_days, duration_days, enabled)
values
  ('11111111-1111-4111-8111-111111111111', 'Welcome gift (business)', 'owner', 'premium', 3, 50, true),
  ('22222222-2222-4222-8222-222222222222', 'Welcome gift (personal)', 'consumer', 'consumer_pro', 3, 50, true)
on conflict (id) do nothing;
