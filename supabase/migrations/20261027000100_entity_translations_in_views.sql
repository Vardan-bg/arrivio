-- Expose every translation row on the content views as JSON, so readers can
-- resolve an entity's text per-field in the requested locale (falling back to
-- the source-locale row) instead of only seeing the source-language columns the
-- views join. The feed/lists previously rendered source text regardless of the
-- page language; this is the read model that fixes it.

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
  t.country_code,
  (
    select jsonb_agg(jsonb_build_object(
      'locale', tr.locale,
      'name', tr.name,
      'description', tr.description,
      'address', tr.address,
      'city', tr.city,
      'state_region', tr.state_region,
      'postcode', tr.postcode,
      'country', tr.country,
      'country_code', tr.country_code
    ) order by tr.locale)
    from public.organization_translations tr
    where tr.organization_id = o.id
  ) as translations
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
  o.status as organization_status,
  o.default_locale as organization_default_locale,
  (
    select jsonb_agg(jsonb_build_object(
      'locale', tr.locale,
      'name', tr.name,
      'description', tr.description,
      'address', tr.address,
      'city', tr.city,
      'state_region', tr.state_region,
      'postcode', tr.postcode,
      'country', tr.country,
      'country_code', tr.country_code
    ) order by tr.locale)
    from public.queue_translations tr
    where tr.queue_id = q.id
  ) as translations,
  (
    select jsonb_agg(jsonb_build_object(
      'locale', otr.locale,
      'name', otr.name,
      'description', otr.description,
      'address', otr.address,
      'city', otr.city,
      'state_region', otr.state_region,
      'postcode', otr.postcode,
      'country', otr.country,
      'country_code', otr.country_code
    ) order by otr.locale)
    from public.organization_translations otr
    where otr.organization_id = q.organization_id
  ) as organization_translations
from public.queues q
left join public.queue_translations t
  on t.queue_id = q.id and t.locale = q.default_locale
left join public.organizations_with_content o on o.id = q.organization_id;

grant select on public.organizations_with_content to anon, authenticated, service_role;
grant select on public.queues_with_content to anon, authenticated, service_role;
