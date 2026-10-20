-- Translation memory for UI locale strings. The key includes the dot-path
-- context (so "Book" as a screen title is not reused for a noun) and a hash of
-- the English source text, so editing the source invalidates the entry.
-- Backend-only, like the notification/outbox tables: RLS on, no API policies.
create table if not exists locale_translation_cache (
  locale text not null,
  context_key text not null,
  source_hash text not null,
  source_text text not null,
  translated_text text not null,
  provider text,
  model text,
  updated_at timestamptz not null default now(),
  primary key (locale, context_key, source_hash)
);

alter table locale_translation_cache enable row level security;

comment on table locale_translation_cache is
  'Validated UI-string translations reused across locale jobs; bypassed by the admin force option.';
