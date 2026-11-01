-- G9: short public alias for queue share/QR links. The UUID remains canonical:
-- exported pages, sitemaps and analytics keep using `id`. The alias is derived
-- from the UUID so it is stable and needs no retry loop, and it exists only to
-- make copied/printed links shorter.
--
-- The alias is public by design (anyone holding the link may open the page), so
-- it carries no more authority than the UUID it names.

alter table public.queues add column if not exists public_code text;

create or replace function public.queue_public_code(source uuid) returns text
language sql immutable as $$
  select 'q-' || substr(replace(source::text, '-', ''), 1, 12)
$$;

update public.queues
set public_code = public.queue_public_code(id)
where public_code is null;

alter table public.queues alter column public_code set not null;
create unique index if not exists queues_public_code_uidx on public.queues(public_code);

create or replace function public.set_queue_public_code() returns trigger
language plpgsql as $$
begin
  -- Printed/copied links must keep working: the alias is insert-only.
  if tg_op = 'UPDATE' then
    if new.public_code is distinct from old.public_code then
      raise exception 'queue_public_code_immutable';
    end if;
    return new;
  end if;
  if new.public_code is null then
    new.public_code := public.queue_public_code(new.id);
  end if;
  return new;
end $$;

drop trigger if exists queues_public_code on public.queues;
create trigger queues_public_code
before insert or update on public.queues
for each row execute function public.set_queue_public_code();

-- `select q.*` in the content view was expanded when the view was created, so a
-- new base-table column is invisible until the view is rebuilt. Keep the same
-- `security_invoker` wrapper pattern used for monitor_auto_print/monitor_qr_scanner.
do $$
declare
  definition text;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'queues_with_content'
      and column_name = 'public_code'
  ) then
    definition := regexp_replace(
      pg_get_viewdef('public.queues_with_content'::regclass, true),
      ';\s*$',
      ''
    );
    execute format(
      'create or replace view public.queues_with_content with (security_invoker = true) as
       select content.*, q.public_code from (%s) content join public.queues q on q.id = content.id',
      definition
    );
  end if;
end $$;

grant select on public.queues_with_content to anon, authenticated, service_role;

-- The alias generator is a backend/trigger helper, not a client RPC. Revoke the
-- default PUBLIC EXECUTE so PostgREST cannot call it (the tenant catalog test
-- pins this classification).
revoke all on function public.queue_public_code(uuid) from public, anon, authenticated;
revoke all on function public.set_queue_public_code() from public, anon, authenticated;
