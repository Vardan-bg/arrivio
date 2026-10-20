begin;
create table public.discovery_publications (
  id uuid primary key default gen_random_uuid(),
  status text not null check (status in ('building','deployed','failed')),
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  error_code text,
  manifest jsonb,
  manifest_hash text
);
create unique index discovery_one_build on public.discovery_publications ((status)) where status='building';
create table public.discovery_changes (
  id uuid primary key default gen_random_uuid(),
  kind text not null check(kind in ('organization','queue','event','system')),
  entity_id uuid,
  organization_id uuid,
  priority boolean not null default false,
  created_at timestamptz not null default now(),
  publication_id uuid references public.discovery_publications(id),
  processed_at timestamptz
);
create index discovery_pending on public.discovery_changes(priority desc,created_at) where processed_at is null;
create table public.discovery_indexnow (
  id uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.discovery_publications(id),
  url text not null,
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  sent_at timestamptz,
  last_error text,
  unique(publication_id,url)
);
create table public.discovery_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check(kind in ('organization','queue','event')),
  entity_id uuid not null,
  locale text not null,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  previous_run_id uuid references public.discovery_runs(id) on delete set null,
  publication_id uuid references public.discovery_publications(id),
  expected_document jsonb not null,
  queries jsonb not null,
  surfaces text[] not null,
  reference_domains text[] not null default '{}'
);
create table public.discovery_observations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.discovery_runs(id) on delete cascade,
  query_id text not null,
  surface text not null,
  product_version text,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  outcome text not null check(outcome in ('answer','unavailable','error')),
  answer_text text,
  citations text[] not null default '{}',
  brand_mentioned boolean,
  fact_checks jsonb not null default '[]',
  unique(run_id,query_id,surface)
);

alter table public.discovery_publications enable row level security;
alter table public.discovery_changes enable row level security;
alter table public.discovery_indexnow enable row level security;
alter table public.discovery_runs enable row level security;
alter table public.discovery_observations enable row level security;
revoke all on public.discovery_publications,public.discovery_changes,public.discovery_indexnow,public.discovery_runs,public.discovery_observations from public,anon,authenticated;
grant all on public.discovery_publications,public.discovery_changes,public.discovery_indexnow,public.discovery_runs,public.discovery_observations to service_role;

create function public.record_discovery_change()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  data jsonb := case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
  before_data jsonb := case when tg_op='UPDATE' then to_jsonb(old) else null end;
  fields text[];
  kind_value text := 'system';
  entity_value uuid;
  organization_value uuid;
  queue_value uuid;
  urgent boolean := tg_op='DELETE';
begin
  case tg_table_name
    when 'organizations' then
      kind_value:='organization'; entity_value:=(data->>'id')::uuid; organization_value:=entity_value;
      fields:=array['status','is_indexable','default_locale','website','contact_phone','contact_email','logo_svg','category','latitude','longitude'];
      urgent:=urgent or data->>'status'<>'confirmed' or data->>'is_indexable'='false';
    when 'organization_translations' then
      kind_value:='organization'; entity_value:=(data->>'organization_id')::uuid; organization_value:=entity_value;
      fields:=array['locale','name','description','address','city','state_region','postcode','country','country_code'];
    when 'queues' then
      kind_value:='queue'; entity_value:=(data->>'id')::uuid; organization_value:=(data->>'organization_id')::uuid;
      fields:=array['status','visibility','is_indexable','organization_id','default_locale','category','mode','latitude','longitude','is_paid','ticket_price','currency','cover_image_url','working_hours'];
      urgent:=urgent or data->>'status'<>'active' or data->>'visibility'<>'listed' or data->>'is_indexable'='false';
    when 'queue_translations' then
      kind_value:='queue'; entity_value:=(data->>'queue_id')::uuid; queue_value:=entity_value;
      fields:=array['locale','name','description','address','city','state_region','postcode','country','country_code'];
    when 'attendance_occurrences' then
      kind_value:='event'; entity_value:=(data->>'id')::uuid; queue_value:=(data->>'queue_id')::uuid;
      fields:=array['queue_id','starts_at','ends_at','timezone','status','capacity','previous_starts_at','cancelled_venue'];
      urgent:=urgent or data->>'status'='cancelled';
    when 'attendance_page_publications' then
      kind_value:='queue'; entity_value:=(data->>'queue_id')::uuid; queue_value:=entity_value;
      fields:=array['revision','document'];
    when 'queue_assignments' then
      queue_value:=(data->>'queue_id')::uuid; organization_value:=(data->>'organization_id')::uuid;
      kind_value:=case when queue_value is null then 'organization' else 'queue' end;
      entity_value:=coalesce(queue_value,organization_value);
      fields:=array['name','description','parent_id','sort_order','queue_id','organization_id'];
    when 'queue_assignment_translations' then
      select a.queue_id,a.organization_id into queue_value,organization_value from public.queue_assignments a where a.id=(data->>'assignment_id')::uuid;
      kind_value:=case when queue_value is null then 'organization' else 'queue' end;
      entity_value:=coalesce(queue_value,organization_value);
      fields:=array['locale','name','description'];
    when 'languages' then fields:=array['enabled'];
    when 'language_resources' then
      if (data->>'published_version') is null and (before_data->>'published_version') is null then return null; end if;
      fields:=array['published_version','published_at'];
    when 'static_route_indexing' then fields:=array['is_indexable']; urgent:=urgent or data->>'is_indexable'='false';
    else return null;
  end case;
  if before_data is not null and not exists (
    select 1 from unnest(fields) field where data->field is distinct from before_data->field
  ) then return null; end if;
  if queue_value is not null then select organization_id into organization_value from public.queues where id=queue_value; end if;
  insert into public.discovery_changes(kind,entity_id,organization_id,priority)
    values(kind_value,entity_value,organization_value,coalesce(urgent,false));
  return null;
end $$;
revoke all on function public.record_discovery_change() from public,anon,authenticated;
do $$ declare table_name text; begin
  foreach table_name in array array['organizations','organization_translations','queues','queue_translations','queue_assignments','queue_assignment_translations','attendance_occurrences','attendance_page_publications','languages','language_resources','static_route_indexing'] loop
    execute format('create trigger discovery_change after insert or update or delete on public.%I for each row execute function public.record_discovery_change()',table_name);
  end loop;
end $$;
insert into public.discovery_changes(kind,priority) values('system',true);
commit;
