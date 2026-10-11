-- Denormalized going count on occurrences.
--
-- The public event page and its JSON-LD need "spots left" without exposing
-- attendance_registrations rows (name/email/phone) to anonymous readers. The
-- count is maintained by a trigger, like queue_assignments.operator_count.

alter table public.attendance_occurrences
  add column if not exists going_count integer not null default 0;

update public.attendance_occurrences ao
set going_count = coalesce((
  select count(*) from public.attendance_registrations r
  where r.occurrence_id = ao.id and r.rsvp_status::text = 'going'
), 0);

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
   where ao.id = target;
  return null;
end $$;

drop trigger if exists attendance_registrations_going_count on public.attendance_registrations;
create trigger attendance_registrations_going_count
after insert or update or delete on public.attendance_registrations
for each row execute function public.sync_occurrence_going_count();
