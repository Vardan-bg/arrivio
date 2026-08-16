-- Phase 8 hardening, part 2: narrow RLS read leaks.
--
-- 1) profiles: `profiles_select_authenticated` used `USING: true` so any
--    authenticated user could SELECT every profile (email, name, role
--    flags). The client only ever reads its own profile (via /api/auth/me),
--    so narrow the policy to own row (+ is_admin for tooling).
--
-- 2) tickets via `any_queue_access`: the "has a ticket in this queue" clause
--    let any customer read EVERY ticket of a queue (other customers' names,
--    statuses). Also replace the global `is_queue_owner` profile flag with a
--    per-queue owner check. Staff (owner/operator) and monitors keep read
--    access; the monitor verify screen reads the ticket list via PostgREST.

drop policy if exists profiles_select_authenticated on profiles;

create policy profiles_select_own on profiles
  for select
  to authenticated
  using (auth.uid() = id or is_admin());

create or replace function public.any_queue_access(q_id uuid)
returns boolean
language sql
security definer
set search_path = 'public'
as $$
  select (
    is_queue_owner(q_id)
    or is_admin()
    or is_queue_operator(q_id)
    or exists (
      select 1
      from queue_monitors qm
      join profiles p2 on p2.email = qm.email
      where qm.queue_id = q_id and p2.id = auth.uid()
    )
  );
$$;
