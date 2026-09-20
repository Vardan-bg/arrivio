-- Queue creation requires the owner role again.
--
-- G1 ("everyone can create a queue is a base capability") deliberately loosened
-- this to `auth.uid() = owner_id` only, and the change was made directly on the
-- live DB with no migration file. The product decision is now the opposite: the
-- UI offers Create Queue only in the owner area, so the database must agree —
-- otherwise any authenticated user could still insert a queue via PostgREST and
-- the guard would be cosmetic.
--
-- `queues_insert_authenticated` (the G1 policy) is replaced by this one.

drop policy if exists queues_insert_authenticated on queues;

drop policy if exists queues_insert_owner_role on queues;
create policy queues_insert_owner_role
on queues for insert
with check (
  auth.uid() = owner_id
  and (
    exists (
      select 1 from profiles p
      where p.id = auth.uid() and p.is_queue_owner
    )
    or is_admin()
  )
  and (
    organization_id is null
    or is_org_owner(organization_id)
    or is_admin()
  )
);
