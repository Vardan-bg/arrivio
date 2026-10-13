-- Content model rework: translation rows are the ONLY authored store.
--
-- Previously the canonical columns on `organizations`/`queues` held the
-- default-language text and `*_translations` held the other locales. That made
-- the default locale a special case in every read/write path. Now every locale
-- (the source locale included) is a translation row; `default_locale` on the
-- entity names the source row (the language other languages are translated
-- from) and doubles as the fallback when a requested locale has no row.
--
-- Existing canonical text is copied into a source-locale row before the columns
-- are dropped, so nothing is lost. `latitude`/`longitude` stay on the entity
-- (physical coordinates are language-independent).
--
-- Read paths use the `*_with_content` views, which join the source-locale row
-- so `name`/`description`/address columns keep working without duplication.
-- The views are `security_invoker`, so the underlying tables' RLS still applies.

-- ---------------------------------------------------------------------------
-- 1. Backfill: canonical columns -> source-locale translation rows.
-- ---------------------------------------------------------------------------
insert into public.organization_translations
  (organization_id, locale, name, description, address, city, state_region,
   postcode, country, country_code)
select id, default_locale, name, description, address, city, state_region,
       postcode, country, country_code
from public.organizations
on conflict (organization_id, locale) do update set
  name = excluded.name,
  description = excluded.description,
  address = excluded.address,
  city = excluded.city,
  state_region = excluded.state_region,
  postcode = excluded.postcode,
  country = excluded.country,
  country_code = excluded.country_code;

insert into public.queue_translations
  (queue_id, locale, name, description, address, city, state_region,
   postcode, country, country_code)
select id, default_locale, name, description, address, city, state_region,
       postcode, country, country_code
from public.queues
on conflict (queue_id, locale) do update set
  name = excluded.name,
  description = excluded.description,
  address = excluded.address,
  city = excluded.city,
  state_region = excluded.state_region,
  postcode = excluded.postcode,
  country = excluded.country,
  country_code = excluded.country_code;

-- ---------------------------------------------------------------------------
-- 2. Functions that wrote/read the canonical text columns.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_queue_owner() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_org_id uuid;
begin
  if new.is_queue_owner and not exists (select 1 from public.organizations where owner_id = new.id) then
    insert into public.organizations (owner_id, status)
    values (new.id, 'draft')
    returning id into v_org_id;
    insert into public.organization_translations (organization_id, locale, name, updated_by)
    values (
      v_org_id,
      'en',
      coalesce(nullif(trim(new.first_name), ''), 'My') || ' organization',
      new.id
    );
  end if;
  return new;
end;
$$;

create or replace function public.get_pending_invitations(p_email text) returns table(id uuid, queue_id uuid, queue_name text, org_name text, token uuid, invited_by_name text, created_at timestamp with time zone)
    language sql stable security definer
    set search_path to 'public'
    as $$
  select
    oi.id,
    oi.queue_id,
    qt.name as queue_name,
    ot.name as org_name,
    oi.token,
    (p.first_name || ' ' || p.last_name) as invited_by_name,
    oi.created_at
  from operator_invitations oi
  join queues q on q.id = oi.queue_id
  left join queue_translations qt on qt.queue_id = q.id and qt.locale = q.default_locale
  join organizations org on org.id = q.organization_id
  left join organization_translations ot
    on ot.organization_id = org.id and ot.locale = org.default_locale
  left join profiles p on p.id = oi.invited_by
  where oi.email = p_email
    and oi.status = 'pending'
    and oi.expires_at > now()
  order by oi.created_at desc;
$$;

-- ---------------------------------------------------------------------------
-- 3. Drop the canonical text columns (indexes on them drop automatically).
-- ---------------------------------------------------------------------------
alter table public.organizations
  drop column name,
  drop column description,
  drop column address,
  drop column city,
  drop column state_region,
  drop column postcode,
  drop column country,
  drop column country_code;

alter table public.queues
  drop column name,
  drop column description,
  drop column address,
  drop column city,
  drop column state_region,
  drop column postcode,
  drop column country,
  drop column country_code;

-- ---------------------------------------------------------------------------
-- 4. Source-locale read views. `security_invoker` keeps the underlying RLS.
-- ---------------------------------------------------------------------------
create or replace view public.organizations_with_content
with (security_invoker = true) as
select
  o.*,
  t.name,
  t.description,
  t.address,
  t.city,
  t.state_region,
  t.postcode,
  t.country,
  t.country_code
from public.organizations o
left join public.organization_translations t
  on t.organization_id = o.id and t.locale = o.default_locale;

create or replace view public.queues_with_content
with (security_invoker = true) as
select
  q.*,
  t.name,
  t.description,
  t.address,
  t.city,
  t.state_region,
  t.postcode,
  t.country,
  t.country_code,
  o.name as organization_name,
  o.status as organization_status
from public.queues q
left join public.queue_translations t
  on t.queue_id = q.id and t.locale = q.default_locale
left join public.organizations_with_content o on o.id = q.organization_id;

grant select on public.organizations_with_content to anon, authenticated, service_role;
grant select on public.queues_with_content to anon, authenticated, service_role;
