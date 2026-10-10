-- K6: translatable structured address on organization_translations.
--
-- The org address block is edited in the content-language editor, so each
-- locale may carry its own structured address alongside name/description.
-- Canonical organizations.* columns remain the default-language fast path.

alter table public.organization_translations
  add column if not exists city text,
  add column if not exists state_region text,
  add column if not exists postcode text,
  add column if not exists country text,
  add column if not exists country_code text;
