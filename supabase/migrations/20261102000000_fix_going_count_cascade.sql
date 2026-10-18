-- Make sync_occurrence_going_count() safe during multi-level cascade deletes.
--
-- Deleting a queue (or an org/account that cascades to its queues) removes the
-- occurrence rows, which cascades to attendance_registrations. PostgreSQL may
-- fire the per-row going_count trigger AFTER the parent queue row is gone but
-- BEFORE the occurrence row is removed; the trigger then updates the doomed
-- occurrence, re-checking attendance_occurrences_queue_id_fkey and aborting the
-- whole cascade with a foreign-key error. Recomputing the count for a row that
-- is being deleted is meaningless, so skip it when the parent queue is gone.

create or replace function public.sync_occurrence_going_count()
returns trigger language plpgsql as $$
declare
  target uuid;
begin
  target := case when tg_op = 'DELETE' then old.occurrence_id else new.occurrence_id end;
  update public.attendance_occurrences ao
     set going_count = (
       select count(*) from public.attendance_registrations r
       where r.occurrence_id = target and r.rsvp_status::text = 'going'
     )
   where ao.id = target
     and exists (select 1 from public.queues q where q.id = ao.queue_id);
  return null;
end $$;
