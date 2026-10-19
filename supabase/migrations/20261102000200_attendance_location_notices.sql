-- Source-locale venue changes and map-pin changes notify registered guests.
-- A translation refresh by itself must not announce an event move.
create function public.enqueue_attendance_location_change(p_queue uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare occurrence record; attendee record;
begin
  for occurrence in select id from attendance_occurrences
    where queue_id = p_queue and status = 'active' and starts_at > now()
    order by id for update
  loop
    update attendance_occurrences set message_version = message_version + 1 where id = occurrence.id;
    update notifications set status = 'cancelled', sent_error = 'location_changed'
      where attendance_occurrence_id = occurrence.id and type <> 'attendance_reminder'
        and status in ('scheduled','suppressed','failed','sending');
    for attendee in select id from attendance_registrations
      where occurrence_id = occurrence.id and rsvp_status in ('going','maybe','waitlisted')
    loop
      perform enqueue_attendance_notice(attendee.id, 'occurrence_updated', now(), '', '{"locationChanged":true}'::jsonb);
    end loop;
  end loop;
end;
$$;

create function public.attendance_location_delivery()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'queue_translations' then
    if (new.address, new.city, new.state_region, new.postcode, new.country, new.country_code)
      is not distinct from (old.address, old.city, old.state_region, old.postcode, old.country, old.country_code)
      then return new; end if;
    if not exists (select 1 from queues where id = new.queue_id and mode = 'attendance' and default_locale = new.locale)
      then return new; end if;
    perform enqueue_attendance_location_change(new.queue_id);
  else
    if new.mode <> 'attendance' or (new.latitude, new.longitude) is not distinct from (old.latitude, old.longitude)
      then return new; end if;
    perform enqueue_attendance_location_change(new.id);
  end if;
  return new;
end;
$$;
create trigger attendance_source_venue_delivery after update of address, city, state_region, postcode, country, country_code
  on public.queue_translations for each row execute function public.attendance_location_delivery();
create trigger attendance_coordinates_delivery after update of latitude, longitude
  on public.queues for each row execute function public.attendance_location_delivery();
revoke all on function public.enqueue_attendance_location_change(uuid) from public, anon, authenticated;
revoke all on function public.attendance_location_delivery() from public, anon, authenticated;
