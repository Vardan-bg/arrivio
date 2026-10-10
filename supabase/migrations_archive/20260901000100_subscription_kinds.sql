-- Split subscriptions by product kind.
--
-- Until now every subscription was implicitly an "owner" subscription: it carried
-- commission_rate/flat_fee, i.e. rates for the money an organization collects. A
-- consumer (B2C) subscription sells platform value to an ordinary person (forecast
-- windows, reminders, freed-slot claims) and must not be confusable with the owner
-- product. One account may legitimately hold both (a laundry owner who also queues
-- at the bank), so the subscription key becomes (owner_id, kind).
--
-- `account_subscriptions` was created ad-hoc on the live DB (no migration file), so
-- this migration is written defensively (IF NOT EXISTS / drop-and-recreate PK).

-- 1. Plans get a product kind and machine-readable feature flags.
alter table subscription_plans
  add column if not exists kind text not null default 'owner';

do $$ begin
  alter table subscription_plans
    add constraint subscription_plans_kind_check check (kind in ('owner', 'consumer'));
exception when duplicate_object then null; end $$;

-- `features` is currently a jsonb array of human-readable strings. Display needs
-- that array, gates need booleans: keep the array as `feature_list` and repurpose
-- `features` for booleans the backend checks.
alter table subscription_plans
  add column if not exists feature_list jsonb not null default '[]'::jsonb;
update subscription_plans set feature_list = features where features::text like '[%';

-- Owner plans keep their current pricing/rates and gain the basic (free-tier)
-- forecast entitlement.
update subscription_plans set features = '{"forecast_basic": true}'::jsonb
  where kind = 'owner';

-- Consumer plans have no commission/rate (the platform does not split ticket
-- money); make those columns nullable so B2C plans can exist.
alter table subscription_plans alter column commission_rate drop not null;
alter table subscription_plans alter column flat_fee drop not null;

-- 2. Seed the consumer product plans.
insert into subscription_plans
  (id, name, description, price_monthly, commission_rate, flat_fee, max_queues,
   feature_list, features, kind, sort_order)
values
  ('consumer_free', 'Free', 'Basic wait-time estimate and today''s best window.',
   0, null, null, null,
   '["Live wait estimate", "Best window today"]'::jsonb,
   '{"forecast_basic": true}'::jsonb, 'consumer', 1),
  ('consumer_premium', 'Personal', 'Personal forecast windows, reminders, and freed-slot claims.',
   4.99, null, null, null,
   '["Personal forecast windows", "Reminders before your booking", "Freed-slot alerts", "Auto-apply freed slots"]'::jsonb,
   '{"forecast_basic": true, "forecast_personal": true, "reminders": true,
     "freed_slots": true, "freed_slots_auto": true}'::jsonb, 'consumer', 2)
on conflict (id) do nothing;

-- 3. Subscriptions are keyed by (owner_id, kind).
alter table account_subscriptions
  add column if not exists kind text not null default 'owner';

do $$ begin
  alter table account_subscriptions
    add constraint account_subscriptions_kind_check check (kind in ('owner', 'consumer'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table account_subscriptions drop constraint account_subscriptions_pkey;
exception when undefined_object then null; end $$;

do $$ begin
  alter table account_subscriptions
    add constraint account_subscriptions_pkey primary key (owner_id, kind);
exception when duplicate_object then null; end $$;

-- 4. Seed a free consumer row for every existing account.
insert into account_subscriptions (owner_id, kind, plan_id, tier)
select id, 'consumer', 'consumer_free', 'consumer_free' from profiles
on conflict (owner_id, kind) do nothing;

-- 5. New profiles get both free rows.
create or replace function public.handle_new_profile_subscription()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  insert into public.account_subscriptions (owner_id, kind, plan_id, tier)
  values (new.id, 'owner', 'free', 'free'),
         (new.id, 'consumer', 'consumer_free', 'consumer_free')
  on conflict (owner_id, kind) do nothing;
  return new;
end;
$function$;

-- 6. Subscription checkout intents must know which product they buy, so the
-- callback finalizes the right subscription row.
alter table payment_intents
  add column if not exists subscription_kind text;

do $$ begin
  alter table payment_intents add constraint payment_intents_subscription_kind_check
    check (subscription_kind is null or subscription_kind in ('owner', 'consumer'));
exception when duplicate_object then null; end $$;
