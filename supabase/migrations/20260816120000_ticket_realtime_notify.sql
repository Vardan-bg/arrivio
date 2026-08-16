create or replace function public.notify_ticket_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  qid uuid;
begin
  if tg_op = 'DELETE' then
    qid := old.queue_id;
  else
    qid := new.queue_id;
  end if;
  perform pg_notify(
    'arrivio_ticket_change',
    json_build_object(
      'queue_id', qid,
      'ticket_id', coalesce(new.id, old.id),
      'event', tg_op
    )::text
  );
  return coalesce(new, old);
end;
$$;

drop trigger if exists tickets_notify on public.tickets;
create trigger tickets_notify
after insert or update or delete on public.tickets
for each row execute function public.notify_ticket_change();
