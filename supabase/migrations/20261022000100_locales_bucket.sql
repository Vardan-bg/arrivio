-- Public Storage bucket for published UI locale files (K1 follow-up).
--
-- Versioned JSON objects (`{code}.{version}.json`) + a `manifest.json`, served
-- via the Storage CDN. Read is public; writes happen only through the backend
-- (service role bypasses RLS), so no write policy is defined.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('locales', 'locales', true, 1048576, array['application/json'])
on conflict (id) do update
  set public = true,
      file_size_limit = 1048576,
      allowed_mime_types = array['application/json'];

drop policy if exists "locales public read" on storage.objects;
create policy "locales public read"
  on storage.objects for select
  using (bucket_id = 'locales');
