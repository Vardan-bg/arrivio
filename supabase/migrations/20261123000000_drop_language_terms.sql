-- The admin-pinned terminology feature (language_terms) was removed: the Fix
-- dialog is the single manual tool for locale strings, so the table and its
-- backend routes/prompt injection are gone.
drop table if exists public.language_terms;
