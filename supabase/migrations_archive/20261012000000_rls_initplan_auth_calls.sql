-- Supabase advisor `auth_rls_initplan` (2026-10-09): every RLS policy below
-- calls auth.uid()/auth.jwt() inline, so the planner may re-evaluate it for
-- each row. Wrapping the call in a scalar subquery forces Postgres to compute
-- it once per query (InitPlan). Semantics are identical; only evaluation
-- count changes. Policy roles/commands are untouched: ALTER POLICY rewrites
-- only the expression.
--
-- Note: ALTER POLICY cannot add/remove USING for INSERT or WITH CHECK for
-- SELECT/DELETE, so each statement mirrors the existing clause precisely.

-- profiles
alter policy profiles_select_own on public.profiles
  using (((select auth.uid()) = id) or is_admin());
alter policy profiles_update_own on public.profiles
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- organizations
alter policy organizations_insert_owner on public.organizations
  with check ((select auth.uid()) = owner_id);
alter policy organizations_update_owner on public.organizations
  using (((select auth.uid()) = owner_id) or is_admin())
  with check (((select auth.uid()) = owner_id) or is_admin());
alter policy organizations_delete_owner on public.organizations
  using (((select auth.uid()) = owner_id) or is_admin());

-- notifications
alter policy notifications_select_own on public.notifications
  using ((user_id = (select auth.uid())) or is_admin());

-- tickets
alter policy tickets_select on public.tickets
  using ((user_id = (select auth.uid())) or is_queue_staff(queue_id) or is_admin());
alter policy tickets_insert on public.tickets
  with check ((user_id = (select auth.uid())) or is_queue_staff(queue_id));
alter policy tickets_update on public.tickets
  using ((user_id = (select auth.uid())) or is_queue_staff(queue_id) or is_admin())
  with check ((user_id = (select auth.uid())) or is_queue_staff(queue_id) or is_admin());
alter policy tickets_delete on public.tickets
  using ((user_id = (select auth.uid())) or is_queue_staff(queue_id) or is_admin());
alter policy tickets_select_monitor on public.tickets
  using (exists (
    select 1 from queue_monitors qm
    where qm.queue_id = tickets.queue_id
      and qm.email = ((select auth.jwt()) ->> 'email')
  ));
alter policy tickets_update_monitor on public.tickets
  using (exists (
    select 1 from queue_monitors qm
    where qm.queue_id = tickets.queue_id
      and qm.email = ((select auth.jwt()) ->> 'email')
  ))
  with check (exists (
    select 1 from queue_monitors qm
    where qm.queue_id = tickets.queue_id
      and qm.email = ((select auth.jwt()) ->> 'email')
  ));

-- queue_assignments
alter policy queue_assignments_select on public.queue_assignments
  using (
    (exists (
      select 1 from queue_operators
      where queue_operators.queue_id = queue_assignments.queue_id
        and queue_operators.operator_id = (select auth.uid())
    ))
    or is_queue_owner(queue_id)
    or is_admin()
  );
alter policy queue_assignments_monitor_select on public.queue_assignments
  using (exists (
    select 1
    from queue_monitors qm
    join profiles p on p.email = qm.email
    where qm.queue_id = queue_assignments.queue_id
      and p.id = (select auth.uid())
  ));

-- queue_monitors
alter policy queue_monitors_select on public.queue_monitors
  using (
    is_queue_owner(queue_id)
    or (exists (
      select 1 from queue_operators
      where queue_operators.queue_id = queue_monitors.queue_id
        and queue_operators.operator_id = (select auth.uid())
    ))
    or is_admin()
  );
alter policy queue_monitors_select_own on public.queue_monitors
  using (email = (
    select profiles.email from profiles
    where profiles.id = (select auth.uid())
    limit 1
  ));

-- queue_operators
alter policy queue_operators_select on public.queue_operators
  using (
    is_queue_owner(queue_id)
    or (operator_id = (select auth.uid()))
    or is_admin()
    or is_queue_operator(queue_id)
  );

-- payouts
alter policy payouts_select_org on public.payouts
  using (organization_id in (
    select organizations.id from organizations
    where (select auth.uid()) = organizations.owner_id
  ));
alter policy payouts_insert_org on public.payouts
  with check (organization_id in (
    select organizations.id from organizations
    where (select auth.uid()) = organizations.owner_id
  ));
alter policy payouts_update_org on public.payouts
  using (organization_id in (
    select organizations.id from organizations
    where (select auth.uid()) = organizations.owner_id
  ));

-- operator_assignments
alter policy operator_assignments_select on public.operator_assignments
  using (
    is_queue_owner(queue_id)
    or (operator_id = (select auth.uid()))
    or is_admin()
    or (
      (queue_id is null)
      and (exists (
        select 1 from queue_assignments qa
        where qa.id = operator_assignments.assignment_id
          and qa.scope = 'org'
          and is_org_owner(qa.organization_id)
      ))
    )
  );

-- queues
alter policy queues_insert_owner_role on public.queues
  with check (
    ((select auth.uid()) = owner_id)
    and (
      (exists (
        select 1 from profiles p
        where p.id = (select auth.uid()) and p.is_queue_owner
      ))
      or is_admin()
    )
    and (organization_id is null or is_org_owner(organization_id) or is_admin())
  );
