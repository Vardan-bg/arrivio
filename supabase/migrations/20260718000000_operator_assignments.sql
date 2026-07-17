-- Add email to profiles for operator lookup
alter table profiles add column if not exists email text;

create or replace function handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, first_name, last_name, email)
  values (
    new.id,
    new.raw_user_meta_data ->> 'first_name',
    new.raw_user_meta_data ->> 'last_name',
    new.email
  );
  return new;
end;
$$;

-- Backfill existing profiles
update profiles set email = (select email from auth.users where auth.users.id = profiles.id) where email is null;

-- Rename operator_categories.category_id -> assignment (text), drop FK to old categories table
alter table operator_categories drop constraint if exists operator_categories_category_id_fkey;
alter table operator_categories rename column category_id to assignment;
alter table operator_categories alter column assignment type text using assignment::text;
alter table operator_categories drop constraint if exists operator_categories_operator_id_category_id_queue_id_key;
alter table operator_categories add unique (operator_id, assignment, queue_id);

-- RPC: add operator directly (by email)
create or replace function add_queue_operator(p_queue_id uuid, p_operator_id uuid, p_assignments text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into queue_operators (queue_id, operator_id, invited_by)
  values (p_queue_id, p_operator_id, auth.uid())
  on conflict (queue_id, operator_id) do update set is_active = true;
  update profiles set is_operator = true where id = p_operator_id;
  if array_length(p_assignments, 1) > 0 then
    insert into operator_categories (queue_id, operator_id, assignment)
    select p_queue_id, p_operator_id, unnest(p_assignments);
  end if;
end;
$$;

-- RPC: replace all assignments for an operator in a queue
create or replace function set_operator_assignments(p_queue_id uuid, p_operator_id uuid, p_assignments text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from operator_categories
  where queue_id = p_queue_id and operator_id = p_operator_id;
  if array_length(p_assignments, 1) > 0 then
    insert into operator_categories (queue_id, operator_id, assignment)
    select p_queue_id, p_operator_id, unnest(p_assignments);
  end if;
end;
$$;

grant execute on function add_queue_operator(uuid, uuid, text[]) to authenticated;
grant execute on function set_operator_assignments(uuid, uuid, text[]) to authenticated;
