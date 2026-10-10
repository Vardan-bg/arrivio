-- Supabase advisor `multiple_permissive_policies` (2026-10-09): permissive
-- policies for the same role+action are OR'd, and Postgres may evaluate each
-- one, so overlapping policies multiply per-row work. Merge each overlapping
-- set into one policy whose expression is the OR of the old ones.
--
-- Semantics are unchanged: permissive policies are already a union, so OR-ing
-- the conditions into a single policy yields the same row set. auth.* calls
-- stay wrapped in scalar subqueries (initplan fix, 20261012000000).

-- tickets SELECT: user own | staff | admin | any_queue_access | monitor
alter policy tickets_select on public.tickets
  using (
    (user_id = (select auth.uid()))
    or is_queue_staff(queue_id)
    or is_admin()
    or any_queue_access(queue_id)
    or exists (
      select 1 from queue_monitors qm
      where qm.queue_id = tickets.queue_id
        and qm.email = ((select auth.jwt()) ->> 'email')
    )
  );
drop policy tickets_select_any_access on public.tickets;
drop policy tickets_select_monitor on public.tickets;

-- tickets UPDATE: same union for both USING and WITH CHECK
alter policy tickets_update on public.tickets
  using (
    (user_id = (select auth.uid()))
    or is_queue_staff(queue_id)
    or is_admin()
    or exists (
      select 1 from queue_monitors qm
      where qm.queue_id = tickets.queue_id
        and qm.email = ((select auth.jwt()) ->> 'email')
    )
  )
  with check (
    (user_id = (select auth.uid()))
    or is_queue_staff(queue_id)
    or is_admin()
    or exists (
      select 1 from queue_monitors qm
      where qm.queue_id = tickets.queue_id
        and qm.email = ((select auth.jwt()) ->> 'email')
    )
  );
drop policy tickets_update_monitor on public.tickets;

-- queue_assignments SELECT: services are public to signed-in users
-- (queue_assignments_user_select was `true` for role authenticated). Fold that
-- into the public policy as a signed-in check so anon keeps the old behavior
-- (the other clauses are all false for anon), and keep operator/owner/admin +
-- monitor access.
alter policy queue_assignments_select on public.queue_assignments
  using (
    (select auth.uid()) is not null
    or is_queue_owner(queue_id)
    or is_admin()
    or exists (
      select 1 from queue_operators
      where queue_operators.queue_id = queue_assignments.queue_id
        and queue_operators.operator_id = (select auth.uid())
    )
    or exists (
      select 1 from queue_monitors qm
      join profiles p on p.email = qm.email
      where qm.queue_id = queue_assignments.queue_id
        and p.id = (select auth.uid())
    )
  );
drop policy queue_assignments_monitor_select on public.queue_assignments;
drop policy queue_assignments_user_select on public.queue_assignments;

-- queue_monitors SELECT: owner | admin | operator | own row by email
alter policy queue_monitors_select on public.queue_monitors
  using (
    is_queue_owner(queue_id)
    or is_admin()
    or exists (
      select 1 from queue_operators
      where queue_operators.queue_id = queue_monitors.queue_id
        and queue_operators.operator_id = (select auth.uid())
    )
    or email = (
      select profiles.email from profiles
      where profiles.id = (select auth.uid())
      limit 1
    )
  );
drop policy queue_monitors_select_own on public.queue_monitors;
