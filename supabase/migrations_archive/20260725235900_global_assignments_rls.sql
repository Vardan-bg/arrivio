-- Helper: is the current user the owner of an org?
create or replace function is_org_owner(target_org_id uuid)
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from organizations
    where id = target_org_id and owner_id = auth.uid()
  );
$$;

-- queue_assignments: allow org-scoped inserts/updates/deletes
drop policy if exists "queue_assignments_insert" on queue_assignments;
create policy "queue_assignments_insert" on queue_assignments
  for insert
  to public
  with check (
    is_queue_owner(queue_id)
    or is_admin()
    or (scope = 'org' and is_org_owner(organization_id))
  );

drop policy if exists "queue_assignments_update" on queue_assignments;
create policy "queue_assignments_update" on queue_assignments
  for update
  to public
  using (
    is_queue_owner(queue_id)
    or is_admin()
    or (queue_id is null and scope = 'org' and is_org_owner(organization_id))
  )
  with check (
    is_queue_owner(queue_id)
    or is_admin()
    or (scope = 'org' and is_org_owner(organization_id))
  );

drop policy if exists "queue_assignments_delete" on queue_assignments;
create policy "queue_assignments_delete" on queue_assignments
  for delete
  to public
  using (
    is_queue_owner(queue_id)
    or is_admin()
    or (queue_id is null and scope = 'org' and is_org_owner(organization_id))
  );

-- operator_assignments: allow global (queue_id=null) operations via org ownership through assignment
drop policy if exists "operator_assignments_insert" on operator_assignments;
create policy "operator_assignments_insert" on operator_assignments
  for insert
  to public
  with check (
    is_queue_owner(queue_id)
    or is_admin()
    or (
      queue_id is null
      and exists (
        select 1 from queue_assignments qa
        where qa.id = assignment_id
          and qa.scope = 'org'
          and is_org_owner(qa.organization_id)
      )
    )
  );

drop policy if exists "operator_assignments_update" on operator_assignments;
create policy "operator_assignments_update" on operator_assignments
  for update
  to public
  using (
    is_queue_owner(queue_id)
    or is_admin()
    or (
      queue_id is null
      and exists (
        select 1 from queue_assignments qa
        where qa.id = assignment_id
          and qa.scope = 'org'
          and is_org_owner(qa.organization_id)
      )
    )
  )
  with check (
    is_queue_owner(queue_id)
    or is_admin()
    or (
      queue_id is null
      and exists (
        select 1 from queue_assignments qa
        where qa.id = assignment_id
          and qa.scope = 'org'
          and is_org_owner(qa.organization_id)
      )
    )
  );

drop policy if exists "operator_assignments_delete" on operator_assignments;
create policy "operator_assignments_delete" on operator_assignments
  for delete
  to public
  using (
    is_queue_owner(queue_id)
    or is_admin()
    or (
      queue_id is null
      and exists (
        select 1 from queue_assignments qa
        where qa.id = assignment_id
          and qa.scope = 'org'
          and is_org_owner(qa.organization_id)
      )
    )
  );

-- operator_assignments select: also allow org owners to see global assignments
drop policy if exists "operator_assignments_select" on operator_assignments;
create policy "operator_assignments_select" on operator_assignments
  for select
  to public
  using (
    is_queue_owner(queue_id)
    or operator_id = auth.uid()
    or is_admin()
    or (
      queue_id is null
      and exists (
        select 1 from queue_assignments qa
        where qa.id = assignment_id
          and qa.scope = 'org'
          and is_org_owner(qa.organization_id)
      )
    )
  );
