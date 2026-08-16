-- Phase 8 hardening: block self-grant / self-edit of privileged fields via PostgREST.
-- Backend (service-role / direct postgres connection) is exempt: current_setting('role')
-- is 'authenticated' or 'anon' only on PostgREST requests.

create or replace function public.protect_profiles_role_flags()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (
    new.is_queue_owner is distinct from old.is_queue_owner
    or new.is_operator is distinct from old.is_operator
  ) then
    if current_setting('role', true) in ('authenticated', 'anon') then
      raise exception 'role flags cannot be changed directly';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_role_flags on public.profiles;
create trigger profiles_protect_role_flags
before update on public.profiles
for each row execute function public.protect_profiles_role_flags();

create or replace function public.protect_orgs_financial_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (
    new.commission_rate is distinct from old.commission_rate
    or new.flat_fee is distinct from old.flat_fee
    or new.subscription_tier is distinct from old.subscription_tier
    or new.subscription_start is distinct from old.subscription_start
    or new.subscription_end is distinct from old.subscription_end
  ) then
    if current_setting('role', true) in ('authenticated', 'anon') then
      raise exception 'financial fields cannot be changed directly';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orgs_protect_financial_fields on public.organizations;
create trigger orgs_protect_financial_fields
before update on public.organizations
for each row execute function public.protect_orgs_financial_fields();