-- Public (anonymous) read access for the SEO page surface.
--
-- Queues, organizations and subscription plans are already anon-readable; the
-- two gaps are services (`queue_assignments`) and events
-- (`attendance_occurrences`), which public queue/event pages need. Both are
-- scoped to genuinely public parents (listed + active queue under a confirmed
-- organization), so nothing private is exposed.

-- Services: readable when the parent queue is public.
drop policy if exists queue_assignments_select_public on public.queue_assignments;
create policy queue_assignments_select_public on public.queue_assignments
  for select using (exists (
    select 1 from public.queues q
    join public.organizations o on o.id = q.organization_id
    where q.id = queue_assignments.queue_id
      and q.status = 'active'
      and q.visibility = 'listed'
      and o.status = 'confirmed'
  ));

-- Events: readable when active and the parent queue is public.
drop policy if exists attendance_occurrences_select_public on public.attendance_occurrences;
create policy attendance_occurrences_select_public on public.attendance_occurrences
  for select using (
    status = 'active'
    and exists (
      select 1 from public.queues q
      join public.organizations o on o.id = q.organization_id
      where q.id = attendance_occurrences.queue_id
        and q.mode = 'attendance'
        and q.status = 'active'
        and q.visibility = 'listed'
        and o.status = 'confirmed'
    )
  );
