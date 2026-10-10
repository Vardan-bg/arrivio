-- Row Level Security for all Arrivio tables.
-- Helper functions first (security definer, so they can check membership
-- tables without recursive RLS evaluation), then policies per table.

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------
create function is_queue_owner(target_queue_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from queues
    where id = target_queue_id and owner_id = auth.uid()
  );
$$;

create function is_queue_operator(target_queue_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from queue_operators
    where queue_id = target_queue_id
      and operator_id = auth.uid()
      and status = 'active'
  );
$$;

create function is_queue_staff(target_queue_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select is_queue_owner(target_queue_id) or is_queue_operator(target_queue_id);
$$;

create function is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false);
$$;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
alter table profiles enable row level security;

create policy profiles_select_own
  on profiles for select
  using (auth.uid() = id or is_admin());

create policy profiles_select_queue_staff
  on profiles for select
  using (
    exists (
      select 1 from tickets t
      where t.user_id = profiles.id and is_queue_staff(t.queue_id)
    )
  );

create policy profiles_update_own
  on profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ---------------------------------------------------------------------------
-- organizations
-- ---------------------------------------------------------------------------
alter table organizations enable row level security;

create policy organizations_select_public
  on organizations for select
  using (true);

create policy organizations_insert_owner
  on organizations for insert
  with check (auth.uid() = owner_id);

create policy organizations_update_owner
  on organizations for update
  using (auth.uid() = owner_id or is_admin())
  with check (auth.uid() = owner_id or is_admin());

create policy organizations_delete_owner
  on organizations for delete
  using (auth.uid() = owner_id or is_admin());

-- ---------------------------------------------------------------------------
-- queues
-- ---------------------------------------------------------------------------
alter table queues enable row level security;

create policy queues_select_public_active
  on queues for select
  using (status = 'active' or is_queue_staff(id) or is_admin());

create policy queues_insert_owner
  on queues for insert
  with check (
    auth.uid() = owner_id
    and coalesce((select is_queue_owner from profiles where id = auth.uid()), false)
  );

create policy queues_update_owner
  on queues for update
  using (is_queue_owner(id) or is_admin())
  with check (is_queue_owner(id) or is_admin());

create policy queues_delete_owner
  on queues for delete
  using (is_queue_owner(id) or is_admin());

-- ---------------------------------------------------------------------------
-- categories
-- ---------------------------------------------------------------------------
alter table categories enable row level security;

create policy categories_select_visible
  on categories for select
  using (
    exists (
      select 1 from queues q
      where q.id = categories.queue_id
        and (q.status = 'active' or is_queue_staff(q.id) or is_admin())
    )
  );

create policy categories_insert_owner
  on categories for insert
  with check (is_queue_owner(queue_id));

create policy categories_update_owner
  on categories for update
  using (is_queue_owner(queue_id) or is_admin())
  with check (is_queue_owner(queue_id) or is_admin());

create policy categories_delete_owner
  on categories for delete
  using (is_queue_owner(queue_id) or is_admin());

-- ---------------------------------------------------------------------------
-- queue_operators
-- ---------------------------------------------------------------------------
alter table queue_operators enable row level security;

create policy queue_operators_select
  on queue_operators for select
  using (is_queue_owner(queue_id) or operator_id = auth.uid() or is_admin());

create policy queue_operators_insert_owner
  on queue_operators for insert
  with check (is_queue_owner(queue_id));

create policy queue_operators_update_owner
  on queue_operators for update
  using (is_queue_owner(queue_id) or is_admin())
  with check (is_queue_owner(queue_id) or is_admin());

create policy queue_operators_delete_owner
  on queue_operators for delete
  using (is_queue_owner(queue_id) or is_admin());

-- ---------------------------------------------------------------------------
-- operator_categories
-- ---------------------------------------------------------------------------
alter table operator_categories enable row level security;

create policy operator_categories_select
  on operator_categories for select
  using (is_queue_owner(queue_id) or operator_id = auth.uid() or is_admin());

create policy operator_categories_insert_owner
  on operator_categories for insert
  with check (is_queue_owner(queue_id));

create policy operator_categories_update_owner
  on operator_categories for update
  using (is_queue_owner(queue_id) or is_admin())
  with check (is_queue_owner(queue_id) or is_admin());

create policy operator_categories_delete_owner
  on operator_categories for delete
  using (is_queue_owner(queue_id) or is_admin());

-- ---------------------------------------------------------------------------
-- operator_invitations
-- ---------------------------------------------------------------------------
alter table operator_invitations enable row level security;

-- Direct table access is owner/admin only. The pre-auth "validate/redeem
-- invitation" flow must NOT go through a public select policy on this table
-- (a `using (true)` policy would let anyone enumerate every invitation's
-- email + token, not just look up the one they hold) -- it goes through the
-- get_invitation_by_token() RPC defined below instead, which is scoped to a
-- single exact token match and returns only the fields needed to redeem it.
create policy operator_invitations_select
  on operator_invitations for select
  using (is_queue_owner(queue_id) or is_admin());

create policy operator_invitations_insert_owner
  on operator_invitations for insert
  with check (is_queue_owner(queue_id));

-- No public/authenticated update policy: redemption happens exclusively
-- through redeem_invitation() below (security definer, atomic, scoped to
-- one exact token). A `status = 'pending'` fallback in a using-clause would
-- let any authenticated user update *any* pending invitation row, not just
-- their own -- same class of bug as the select policy above.
create policy operator_invitations_update_owner
  on operator_invitations for update
  using (is_queue_owner(queue_id) or is_admin())
  with check (is_queue_owner(queue_id) or is_admin());

create policy operator_invitations_delete_owner
  on operator_invitations for delete
  using (is_queue_owner(queue_id) or is_admin());

-- Security-definer RPC: look up a single invitation by its exact token.
-- Callable by anon (pre-auth) and authenticated roles. Bypasses the
-- owner/admin-only select policy above by design, but only ever returns the
-- one row matching the exact token argument -- never a full table scan.
create function get_invitation_by_token(p_token uuid)
returns table (
  id uuid,
  queue_id uuid,
  email text,
  status invitation_status,
  expires_at timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  select oi.id, oi.queue_id, oi.email, oi.status, oi.expires_at
  from operator_invitations oi
  where oi.token = p_token
    and oi.status = 'pending'
    and oi.expires_at > now();
$$;

grant execute on function get_invitation_by_token(uuid) to anon, authenticated;

-- Security-definer RPC: atomically redeem an invitation for the calling
-- user. Uses auth.uid() rather than a client-supplied user id -- otherwise
-- any authenticated caller could pass an arbitrary user id and grant the
-- operator role to someone else's account.
create function redeem_invitation(p_token uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invitation operator_invitations%rowtype;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Must be authenticated to redeem an invitation';
  end if;

  select * into v_invitation
  from operator_invitations
  where token = p_token
    and status = 'pending'
    and expires_at > now()
  for update;

  if not found then
    raise exception 'Invitation not found, already used, or expired';
  end if;

  update operator_invitations
  set status = 'accepted', used_by = v_user_id, used_at = now()
  where id = v_invitation.id;

  insert into queue_operators (queue_id, operator_id, invited_by)
  values (v_invitation.queue_id, v_user_id, v_invitation.invited_by)
  on conflict (queue_id, operator_id) do update set is_active = true;

  update profiles set is_operator = true where id = v_user_id;

  return v_invitation.queue_id;
end;
$$;

grant execute on function redeem_invitation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- tickets
-- ---------------------------------------------------------------------------
alter table tickets enable row level security;

create policy tickets_select
  on tickets for select
  using (user_id = auth.uid() or is_queue_staff(queue_id) or is_admin());

create policy tickets_insert
  on tickets for insert
  with check (user_id = auth.uid() or is_queue_staff(queue_id));

create policy tickets_update
  on tickets for update
  using (user_id = auth.uid() or is_queue_staff(queue_id) or is_admin())
  with check (user_id = auth.uid() or is_queue_staff(queue_id) or is_admin());

create policy tickets_delete
  on tickets for delete
  using (user_id = auth.uid() or is_queue_staff(queue_id) or is_admin());

-- ---------------------------------------------------------------------------
-- notifications (writes come from server-side/service role, which bypasses
-- RLS entirely; clients only ever read their own).
-- ---------------------------------------------------------------------------
alter table notifications enable row level security;

create policy notifications_select_own
  on notifications for select
  using (user_id = auth.uid() or is_admin());

-- ---------------------------------------------------------------------------
-- analytics_snapshots (written by service role only; staff can read).
-- ---------------------------------------------------------------------------
alter table analytics_snapshots enable row level security;

create policy analytics_snapshots_select_staff
  on analytics_snapshots for select
  using (is_queue_staff(queue_id) or is_admin());
