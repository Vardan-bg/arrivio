-- Organization review: richer org profile + reviewer role.
--
-- Reviewer decides whether an owner's queues become publicly discoverable
-- (browse/search filter on organizations.status = 'confirmed'). Submitted orgs
-- must carry enough identity + accountability + content for that call.
-- Applied live via supabase MCP.

alter table public.profiles
  add column if not exists is_reviewer boolean not null default false;

alter table public.organizations
  add column if not exists category text,
  add column if not exists country text,
  add column if not exists country_code text,
  add column if not exists city text,
  add column if not exists state_region text,
  add column if not exists postcode text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists contact_email text,
  add column if not exists contact_phone text,
  add column if not exists website text,
  add column if not exists registration_id text;

create index if not exists organizations_category_idx
  on public.organizations (category) where status = 'confirmed';

-- is_reviewer / is_admin are privileged: block direct PostgREST self-grant.
-- The backend (service-role / direct postgres connection) is exempt because
-- current_setting('role') is 'authenticated' or 'anon' only on PostgREST requests.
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
    or new.is_admin is distinct from old.is_admin
    or new.is_reviewer is distinct from old.is_reviewer
  ) then
    if current_setting('role', true) in ('authenticated', 'anon') then
      raise exception 'role flags cannot be changed directly';
    end if;
  end if;
  return new;
end;
$$;
