-- A freed-slot offer reserves a slot: it reads as taken for everyone else and as
-- "active" for its holder. Without a signal, clients only learn about it on the
-- next poll — so a freshly reserved slot flashed as free right after its release
-- (ticket signal) then showed busy only on refresh. Broadcast on the same
-- channel clients already use for tickets.
--
-- Only `status` updates fire (not the periodic re-push's `last_notified_at`
-- writes), so the alarm re-push does not spam change signals.
create or replace function public.notify_slot_offer_change()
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
      'ticket_id', null,
      'event', 'slot_offer'
    )::text
  );
  return coalesce(new, old);
end;
$$;

drop trigger if exists slot_offers_notify on public.slot_offers;
create trigger slot_offers_notify
after insert or delete or update of status on public.slot_offers
for each row execute function public.notify_slot_offer_change();
