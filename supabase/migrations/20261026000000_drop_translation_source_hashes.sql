-- Freshness tracking is gone: the editor translates from the current (possibly
-- unsaved) source snapshot and Save is the user's confirmation, so the source
-- hashes that powered `ai_outdated`/`manual_outdated` are dead storage.
-- `ai_content_hash` stays: it is the hash of the AI *output* and drives the
-- simple AI-vs-manual origin distinction.

alter table public.organization_translations drop column if exists field_hashes;
alter table public.queue_translations drop column if exists field_hashes;
