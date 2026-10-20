begin;

alter table public.attendance_occurrences
  add column previous_starts_at timestamptz,
  add column cancelled_at timestamptz,
  add column cancelled_venue jsonb;

create function public.capture_occurrence_public_history()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.starts_at is distinct from old.starts_at then
    new.previous_starts_at := old.starts_at;
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    new.cancelled_at := now();
    select jsonb_build_object(
      'latitude', q.latitude, 'longitude', q.longitude,
      'translations', coalesce((select jsonb_agg(jsonb_build_object(
        'locale', t.locale, 'name', t.name, 'address', t.address,
        'city', t.city, 'state_region', t.state_region, 'postcode', t.postcode,
        'country', t.country, 'country_code', t.country_code
      )) from public.queue_translations t where t.queue_id = q.id), '[]'::jsonb)
    ) into new.cancelled_venue from public.queues q where q.id = new.queue_id;
  end if;
  return new;
end $$;
revoke all on function public.capture_occurrence_public_history() from public, anon, authenticated;
create trigger attendance_occurrences_public_history
before update of starts_at, status on public.attendance_occurrences
for each row execute function public.capture_occurrence_public_history();

-- Public history has the same parent visibility constraints as an active date.
-- Registration rows, pass credentials, drafts and delivery metadata stay private.
drop policy attendance_occurrences_select_public on public.attendance_occurrences;
create policy attendance_occurrences_select_public on public.attendance_occurrences
for select using (
  status in ('active', 'closed', 'cancelled') and exists (
    select 1 from public.queues q join public.organizations o on o.id = q.organization_id
    where q.id = attendance_occurrences.queue_id and q.mode = 'attendance'
      and q.status = 'active' and q.visibility = 'listed' and o.status = 'confirmed'
  )
);
notify pgrst, 'reload schema';
commit;
