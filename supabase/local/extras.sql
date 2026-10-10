-- Cross-schema objects the `public` schema dump cannot carry.
-- Applied after the remote public-schema snapshot during a local DB restore.
-- Keep idempotent: safe to run repeatedly.

-- ---------------------------------------------------------------------------
-- Auto-create a profile row whenever a new auth user is created.
-- (Function lives in public; the trigger sits on auth.users.)
-- ---------------------------------------------------------------------------
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Public storage bucket for queue covers + its access policies.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'queue-covers',
  'queue-covers',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = true,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "queue covers public read" on storage.objects;
create policy "queue covers public read"
  on storage.objects for select
  using (bucket_id = 'queue-covers');

drop policy if exists "queue covers insert own folder" on storage.objects;
create policy "queue covers insert own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'queue-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "queue covers update own folder" on storage.objects;
create policy "queue covers update own folder"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'queue-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "queue covers delete own folder" on storage.objects;
create policy "queue covers delete own folder"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'queue-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
