-- Revert org-level moderator system, restore queue-level assignments

-- Drop broken overloads
drop function if exists add_queue_operator(uuid, uuid, text[]);
drop function if exists set_operator_assignments(uuid, uuid, text[]);

-- Drop org-level tables and RPCs
drop table if exists moderator_assignments;
drop table if exists org_moderators;
drop table if exists org_assignments;

drop function if exists add_org_moderator;
drop function if exists set_moderator_assignments;

-- Re-create queue_assignments (service-reason tree, per queue)
create table queue_assignments (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references queues (id) on delete cascade,
  parent_id uuid references queue_assignments (id) on delete cascade,
  name text not null,
  description text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index queue_assignments_queue_id_idx on queue_assignments (queue_id);
create index queue_assignments_parent_id_idx on queue_assignments (parent_id);

create trigger queue_assignments_set_updated_at
  before update on queue_assignments
  for each row execute function set_updated_at();

alter table queue_assignments enable row level security;

create policy queue_assignments_select
  on queue_assignments for select
  using (exists (select 1 from queue_operators where queue_operators.queue_id = queue_assignments.queue_id and queue_operators.operator_id = auth.uid()) or is_queue_owner(queue_assignments.queue_id) or is_admin());

create policy queue_assignments_insert
  on queue_assignments for insert
  with check (is_queue_owner(queue_id) or is_admin());

create policy queue_assignments_update
  on queue_assignments for update
  using (is_queue_owner(queue_id) or is_admin())
  with check (is_queue_owner(queue_id) or is_admin());

create policy queue_assignments_delete
  on queue_assignments for delete
  using (is_queue_owner(queue_id) or is_admin());

-- Re-create operator_assignments (links queue_operators to queue_assignments)
create table operator_assignments (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references queues (id) on delete cascade,
  operator_id uuid not null references profiles (id) on delete cascade,
  assignment_id uuid not null references queue_assignments (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (operator_id, assignment_id, queue_id)
);

create index operator_assignments_queue_id_idx on operator_assignments (queue_id);
create index operator_assignments_operator_id_idx on operator_assignments (operator_id);
create index operator_assignments_assignment_id_idx on operator_assignments (assignment_id);

alter table operator_assignments enable row level security;

create policy operator_assignments_select
  on operator_assignments for select
  using (is_queue_owner(queue_id) or operator_id = auth.uid() or is_admin());

create policy operator_assignments_insert
  on operator_assignments for insert
  with check (is_queue_owner(queue_id) or is_admin());

create policy operator_assignments_update
  on operator_assignments for update
  using (is_queue_owner(queue_id) or is_admin())
  with check (is_queue_owner(queue_id) or is_admin());

create policy operator_assignments_delete
  on operator_assignments for delete
  using (is_queue_owner(queue_id) or is_admin());

-- RPC: add operator with assignment IDs
create or replace function add_queue_operator(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into queue_operators (queue_id, operator_id, invited_by)
  values (p_queue_id, p_operator_id, auth.uid())
  on conflict (queue_id, operator_id) do update set status = 'active';
  update profiles set is_operator = true where id = p_operator_id;
  if p_assignment_ids is not null and array_length(p_assignment_ids, 1) > 0 then
    insert into operator_assignments (queue_id, operator_id, assignment_id)
    select p_queue_id, p_operator_id, unnest(p_assignment_ids);
  end if;
end;
$$;

-- RPC: replace all assignments for an operator
create or replace function set_operator_assignments(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from operator_assignments
  where queue_id = p_queue_id and operator_id = p_operator_id;
  if p_assignment_ids is not null and array_length(p_assignment_ids, 1) > 0 then
    insert into operator_assignments (queue_id, operator_id, assignment_id)
    select p_queue_id, p_operator_id, unnest(p_assignment_ids);
  end if;
end;
$$;

-- Update is_queue_staff: remove org_moderators check
create or replace function is_queue_staff(target_queue_id uuid)
returns boolean
language sql
stable security definer
set search_path = public
as $$
  select is_queue_owner(target_queue_id) or is_queue_operator(target_queue_id);
$$;

-- Grant execute
grant execute on function add_queue_operator(uuid, uuid, uuid[]) to authenticated;
grant execute on function set_operator_assignments(uuid, uuid, uuid[]) to authenticated;
