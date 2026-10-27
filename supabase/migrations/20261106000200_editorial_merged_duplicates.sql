-- Retain source/identity audit for consolidated articles, without showing or restoring the alias.
alter table public.editorial_events
  add column merged_into uuid references public.editorial_events(id) on delete set null,
  add constraint editorial_merged_disabled check (merged_into is null or (status = 'disabled' and merged_into <> id));
