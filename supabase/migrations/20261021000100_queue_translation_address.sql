-- Queue address parity with organizations (K2/K6 follow-up).
--
-- The queue location block is now edited in the content-language editor, so
-- each locale may carry its own structured address alongside name/description.
-- Canonical queues.* columns remain the default-language fast path.

alter table public.queue_translations
  add column if not exists address text,
  add column if not exists city text,
  add column if not exists state_region text,
  add column if not exists postcode text,
  add column if not exists country text,
  add column if not exists country_code text;
