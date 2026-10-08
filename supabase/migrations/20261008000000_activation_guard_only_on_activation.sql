-- Visibility, location, and other unrelated queue updates must not re-run the
-- activation gate. Existing queues can be active while staffing is being
-- repaired; only creation or a real transition into active must be blocked.
create or replace function public.enforce_queue_activation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.mode = 'booking' and new.status = 'active' then
    if tg_op <> 'INSERT' and old.status is not distinct from new.status then
      return new;
    end if;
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
