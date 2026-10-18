-- Row visibility is intentional for business discovery; internal review,
-- registration and account/fee fields must not travel with those public rows.
-- Keep the content view's existing columns/types and invoker security, while
-- the narrow accessor checks private-field access against the caller's identity.
create function public.organization_private_fields(target_org_id uuid) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce((
    select jsonb_build_object(
      'subscription_tier',o.subscription_tier,'subscription_start',o.subscription_start,
      'subscription_end',o.subscription_end,'commission_rate',o.commission_rate,
      'flat_fee',o.flat_fee,'submitted_at',o.submitted_at,'reviewed_at',o.reviewed_at,
      'review_note',o.review_note,'registration_id',o.registration_id
    ) from public.organizations o where o.id=target_org_id and (
      current_setting('role',true) not in ('anon','authenticated')
      or o.owner_id=(select auth.uid())
      or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and (p.is_admin or p.is_reviewer))
    )
  ),'{}'::jsonb);
$$;
revoke execute on function public.organization_private_fields(uuid) from public;
grant execute on function public.organization_private_fields(uuid) to anon,authenticated,service_role;

do $$
declare
  private_names text[] := array['subscription_tier','subscription_start','subscription_end',
    'commission_rate','flat_fee','submitted_at','reviewed_at','review_note','registration_id'];
  projection text;
  public_columns text;
begin
  select string_agg(case when a.attname=any(private_names)
      then format('(private.fields->>%L)::%s as %I',a.attname,format_type(a.atttypid,a.atttypmod),a.attname)
      else format('o.%I',a.attname) end,',' order by a.attnum),
    string_agg(format('%I',a.attname),',' order by a.attnum) filter(where not a.attname=any(private_names))
    into projection,public_columns
  from pg_attribute a where a.attrelid='public.organizations'::regclass and a.attnum>0 and not a.attisdropped;

  execute format($view$
    create or replace view public.organizations_with_content with(security_invoker=true) as
    select %s,t.name,t.description,t.address,t.city,t.state_region,t.postcode,t.country,t.country_code,
      (select jsonb_agg(jsonb_build_object(
        'locale',tr.locale,'name',tr.name,'description',tr.description,'address',tr.address,
        'city',tr.city,'state_region',tr.state_region,'postcode',tr.postcode,
        'country',tr.country,'country_code',tr.country_code
      ) order by tr.locale) from public.organization_translations tr where tr.organization_id=o.id) as translations
    from public.organizations o
    left join public.organization_translations t on t.organization_id=o.id and t.locale=o.default_locale
    left join lateral (select public.organization_private_fields(o.id) as fields offset 0) private on true
  $view$,projection);

  revoke select on public.organizations from public,anon,authenticated;
  execute format('grant select (%s) on public.organizations to anon,authenticated',public_columns);
end;
$$;
notify pgrst, 'reload schema';
