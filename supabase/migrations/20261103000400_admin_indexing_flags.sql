-- Row ownership permits editing public details, not platform indexing policy.
-- Invoker security preserves the PostgREST role here. The authorized admin API
-- writes through the backend connection; even an admin's direct client write
-- must use that endpoint instead.
create function public.protect_indexing_flags() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
  if current_user in ('anon','authenticated') then
    if (tg_op='INSERT' and new.is_indexable is distinct from true)
      or (tg_op='UPDATE' and new.is_indexable is distinct from old.is_indexable) then
      raise exception 'indexing changes require the admin backend' using errcode='42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger protect_indexing_flags before insert or update on public.organizations
for each row execute function public.protect_indexing_flags();
create trigger protect_indexing_flags before insert or update on public.queues
for each row execute function public.protect_indexing_flags();
revoke execute on function public.protect_indexing_flags() from public,anon,authenticated;
