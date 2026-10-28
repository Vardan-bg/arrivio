begin;

-- Editorial articles affect the whole public site without belonging to an organization.
create function public.record_editorial_discovery_change()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  previous jsonb := case when tg_op='INSERT' then '{}'::jsonb else to_jsonb(old) end;
  current_row jsonb := case when tg_op='DELETE' then '{}'::jsonb else to_jsonb(new) end;
  was_public boolean := coalesce(previous->>'status'='published' and previous->>'merged_into' is null,false);
  is_public boolean := coalesce(current_row->>'status'='published' and current_row->>'merged_into' is null,false);
begin
  if not was_public and not is_public then return null; end if;
  if tg_op='UPDATE' and not exists (
    select 1 from unnest(array['status','merged_into','is_indexable','facts','translations','category','topic','published_at']) field
    where previous->field is distinct from current_row->field
  ) then return null; end if;
  insert into public.discovery_changes(kind,entity_id,priority)
  values ('system',coalesce((current_row->>'id')::uuid,(previous->>'id')::uuid),
    was_public and (not is_public or (previous->>'is_indexable'='true' and current_row->>'is_indexable'='false')));
  return null;
end $$;
revoke all on function public.record_editorial_discovery_change() from public,anon,authenticated;
create trigger editorial_discovery_change after insert or update or delete on public.editorial_events
for each row execute function public.record_editorial_discovery_change();

-- Existing published articles also need the first artifact containing the new route class.
insert into public.discovery_changes(kind,priority)
select 'system',true where exists(select 1 from public.editorial_events where status='published' and merged_into is null);
commit;
