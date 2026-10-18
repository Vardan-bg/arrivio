-- Legacy RPCs predate the authorized backend. They are not client APIs anymore.
-- Removing table write policies does not protect SECURITY DEFINER functions.
revoke execute on function public.add_queue_operator(uuid, uuid, uuid[]) from public, anon, authenticated;
revoke execute on function public.set_operator_assignments(uuid, uuid, uuid[]) from public, anon, authenticated;
revoke execute on function public.get_pending_invitations(text) from public, anon, authenticated;
revoke execute on function public.get_invitation_by_token(uuid) from public, anon, authenticated;
revoke execute on function public.redeem_invitation(uuid) from public, anon, authenticated;
revoke execute on function public.check_queue_invitation(text, uuid) from public, anon, authenticated;
revoke execute on function public.check_email_exists(text) from public, anon, authenticated;
revoke execute on function public.count_queue_tickets(uuid) from public, anon, authenticated;
revoke execute on function public.get_next_ticket_number(uuid) from public, anon, authenticated;

-- The backend still calls get_next_ticket_number while booking. Owner/service
-- execution is retained for all legacy helpers, without any client grants.
grant execute on function public.add_queue_operator(uuid, uuid, uuid[]) to service_role;
grant execute on function public.set_operator_assignments(uuid, uuid, uuid[]) to service_role;
grant execute on function public.get_pending_invitations(text) to service_role;
grant execute on function public.get_invitation_by_token(uuid) to service_role;
grant execute on function public.redeem_invitation(uuid) to service_role;
grant execute on function public.check_queue_invitation(text, uuid) to service_role;
grant execute on function public.check_email_exists(text) to service_role;
grant execute on function public.count_queue_tickets(uuid) to service_role;
grant execute on function public.get_next_ticket_number(uuid) to service_role;

-- Triggers do not require caller EXECUTE at firing time. Keep their functions
-- off the RPC surface, and require deliberate grants for future public functions.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as signature from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prorettype='pg_catalog.trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.signature);
  end loop;
end;
$$;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
-- Schema-level REVOKE cannot cancel PostgreSQL's global PUBLIC default grant.
alter default privileges revoke execute on functions from public, anon, authenticated;

-- profiles.email is an authorization identity (monitor/invitation lookup), not
-- an editable contact field. Only trusted account-management code may change it.
create function public.protect_profile_email() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.email is distinct from old.email and current_user in ('anon','authenticated') then
    raise exception 'profile email identity cannot be changed directly' using errcode='42501';
  end if;
  return new;
end;
$$;
create trigger protect_profile_email before update on public.profiles
for each row execute function public.protect_profile_email();

-- A foreign key verifies existence, not tenant consistency. A foreign parent
-- also causes cross-tenant cascading deletes; reject it at the database boundary.
create function public.check_assignment_scope() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.parent_id is not null and not exists (
    select 1 from public.queue_assignments p where p.id=new.parent_id
      and p.id<>new.id and p.scope=new.scope
      and p.queue_id is not distinct from new.queue_id
      and p.organization_id is not distinct from new.organization_id
  ) then
    raise exception 'assignment parent must belong to the same scope' using errcode='23514';
  end if;
  if tg_op='UPDATE' and (
    new.queue_id is distinct from old.queue_id or
    new.organization_id is distinct from old.organization_id or new.scope is distinct from old.scope
  ) then
    -- Scope is immutable: moving a service would strand its children, tickets
    -- and staff links. Create a service in the target scope instead.
    raise exception 'assignment scope cannot be changed' using errcode='23514';
  end if;
  return new;
end;
$$;
create trigger check_assignment_scope before insert or update on public.queue_assignments
for each row execute function public.check_assignment_scope();

create function public.check_operator_assignment_scope() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (
    select 1 from public.queue_assignments a where a.id=new.assignment_id
      and ((a.scope='queue' and new.queue_id=a.queue_id)
        or (a.scope='org' and (new.queue_id is null or exists (
          select 1 from public.queues q where q.id=new.queue_id and q.organization_id=a.organization_id
        ))))
  ) then
    raise exception 'operator assignment must belong to the same queue scope' using errcode='23514';
  end if;
  return new;
end;
$$;
create trigger check_operator_assignment_scope before insert or update on public.operator_assignments
for each row execute function public.check_operator_assignment_scope();

revoke execute on function public.protect_profile_email() from public, anon, authenticated;
revoke execute on function public.check_assignment_scope() from public, anon, authenticated;
revoke execute on function public.check_operator_assignment_scope() from public, anon, authenticated;
notify pgrst, 'reload schema';
