-- Expand the previous default; preserve any administrator's custom selection.
-- No UI language resources or existing articles are regenerated.
update public.editorial_countries
set locales = array['en','hi','bn','te','mr','ta','ur','gu','kn']::text[]
where code = 'IN' and locales = array['en','hi','bn','te']::text[];
