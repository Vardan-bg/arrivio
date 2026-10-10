-- H7: retire the duplicated `tier` column.
--
-- `subscription_plans.tier` was already dropped in 20260901000100 (the display
-- array became `feature_list`, boolean gates became `features`).
-- `account_subscriptions.tier` remained a second copy of `plan_id`: every writer
-- set `tier = plan_id` and the only reader compared it back to a plan id. Make
-- `plan_id` the single source of truth.
--
-- Premium analytics also stops being a plan-id string check and becomes the same
-- kind of capability flag the rest of the entitlements already use.

alter table account_subscriptions drop column if exists tier;

create or replace function public.handle_new_profile_subscription()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  insert into public.account_subscriptions (owner_id, kind, plan_id)
  values (new.id, 'owner', 'free'),
         (new.id, 'consumer', 'consumer_free')
  on conflict (owner_id, kind) do nothing;
  return new;
end;
$function$;

update subscription_plans
  set features = features || '{"analytics_premium": true}'::jsonb
  where id = 'premium';
