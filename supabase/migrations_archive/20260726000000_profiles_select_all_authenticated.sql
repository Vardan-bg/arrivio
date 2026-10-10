-- Allow any authenticated user to read basic profile info (name)
drop policy if exists "profiles_select_authenticated" on profiles;
create policy "profiles_select_authenticated" on profiles
  for select
  to authenticated
  using (true);
