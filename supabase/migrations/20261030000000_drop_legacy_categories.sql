-- Drop the legacy per-queue category tree (`categories` + `category_translations`).
--
-- It was superseded by `queue_assignments` (the per-service tree the operator
-- assignment UI and booking flow use). `tickets.category_id` was never written
-- by the current booking path (`assignment_id` replaced it) and holds no rows,
-- so the FK/column and both tables go together.
alter table public.tickets drop column if exists category_id;

drop table if exists public.category_translations;
drop table if exists public.categories;
