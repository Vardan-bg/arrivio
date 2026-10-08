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

create policy "queue covers public read"
  on storage.objects for select
  using (bucket_id = 'queue-covers');

create policy "queue covers insert own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'queue-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "queue covers update own folder"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'queue-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "queue covers delete own folder"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'queue-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
