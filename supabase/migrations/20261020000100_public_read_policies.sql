-- Public (anonymous) read access for the SEO page surface.
--
-- Queues and organizations are already anon-readable; the gaps are services
-- (`queue_assignments`) and events (`attendance_occurrences`), which public
-- queue/event pages need.
--
-- IMPORTANT: this repo forbids multiple permissive policies per table+action
-- (see backend/tests/rls.test.ts), so anonymous access to queue_assignments is
-- folded into the EXISTING select policy rather than added as a second one.

-- Services: widen the existing select policy with the public-queue clause.
alter policy queue_assignments_select on public.queue_assignments using (
  ((( SELECT auth.uid() AS uid) IS NOT NULL)
    OR public.is_queue_owner(queue_id)
    OR public.is_admin()
    OR (EXISTS (
      SELECT 1 FROM public.queue_operators
      WHERE queue_operators.queue_id = queue_assignments.queue_id
        AND queue_operators.operator_id = ( SELECT auth.uid() )
    ))
    OR (EXISTS (
      SELECT 1 FROM public.queue_monitors qm
      JOIN public.profiles p ON p.email = qm.email
      WHERE qm.queue_id = queue_assignments.queue_id
        AND p.id = ( SELECT auth.uid() )
    ))
    OR (EXISTS (
      SELECT 1 FROM public.queues q
      JOIN public.organizations o ON o.id = q.organization_id
      WHERE q.id = queue_assignments.queue_id
        AND q.status = 'active'
        AND q.visibility = 'listed'
        AND o.status = 'confirmed'
    )))
);

-- Events: readable when active and the parent queue is public. (No prior policy
-- existed on this table, so this is a single, permissible policy.)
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
