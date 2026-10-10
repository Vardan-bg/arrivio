-- A booking queue may only be active when it has at least one staffed service
-- (an assignment with an operator), so customers never see a queue nobody can
-- serve. New booking queues are created paused and activated once staffed.
--
-- Enforced in the DB because queue status is written through PostgREST (RLS),
-- not the backend.

create or replace function public.enforce_queue_activation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.mode = 'booking' and new.status = 'active' then
    if not exists (
      select 1
      from queue_assignments qa
      where (
        qa.queue_id = new.id
        or (qa.scope = 'org' and new.organization_id is not null and qa.organization_id = new.organization_id)
      )
        and qa.operator_count > 0
    ) then
      raise exception 'queue_needs_staffed_service' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists queues_enforce_activation on queues;
create trigger queues_enforce_activation
  before insert or update on queues
  for each row execute function public.enforce_queue_activation();
