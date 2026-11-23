-- The admin Languages panel re-read every stored locale's full JSON (the
-- `data` column) on each refresh just to count translated keys. With a
-- translation job running the panel refreshes every few seconds, so that
-- polling was metered as database egress — a multi-MB read per poll on the
-- live project. Store the count on the row instead; the list query then reads
-- one integer per locale.
alter table public.language_resources
  add column if not exists translated_count integer not null default 0;

-- Backfill from the stored drafts. Pipeline drafts (and manual fixes) contain
-- only English source paths, so counting every string leaf outside the
-- untranslated `legal` section equals the source-coverage count the backend
-- writes from now on (`countTranslatedLeaves`).
with recursive leaves(code, path, node) as (
  select r.code, array[]::text[], r.data
  from public.language_resources r
  union all
  select l.code, l.path || e.key, e.value
  from leaves l
  cross join lateral jsonb_each(
    case when jsonb_typeof(l.node) = 'object' then l.node else '{}'::jsonb end
  ) as e(key, value)
  where jsonb_typeof(l.node) = 'object'
)
update public.language_resources r
set translated_count = coalesce((
  select count(*)::int
  from leaves l
  where l.code = r.code
    and jsonb_typeof(l.node) = 'string'
    and l.path[1] is distinct from 'legal'
), 0);
