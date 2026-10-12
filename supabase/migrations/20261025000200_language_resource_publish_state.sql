-- Publish state per UI locale resource: the PG row is the draft (source of
-- truth), the published Storage file/manifest is the "live" version. The admin
-- panel uses these to show "draft" vs "published" and to offer publishing only
-- for languages with unpublished changes.

alter table public.language_resources
  add column if not exists published_version text,
  add column if not exists published_at timestamptz;
