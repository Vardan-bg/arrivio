-- Queue-wide entrance printing policy; the hardware choice stays on each device.
alter table public.queues add column if not exists monitor_auto_print boolean not null default false;
comment on column public.queues.monitor_auto_print is
  'Print automatically after ticket issue/confirmation or attendance check-in on an entrance monitor.';

-- Append to the existing view without reordering its columns or losing grants.
-- PostgreSQL expands q.* when a view is created, so it does not gain new columns automatically.
do $$
declare definition text;
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public'
    and table_name = 'queues_with_content' and column_name = 'monitor_auto_print') then
    definition := regexp_replace(pg_get_viewdef('public.queues_with_content'::regclass, true), ';\s*$', '');
    execute format('create or replace view public.queues_with_content with (security_invoker = true) as select content.*, q.monitor_auto_print from (%s) content join public.queues q on q.id = content.id', definition);
  end if;
end $$;
notify pgrst, 'reload schema';
