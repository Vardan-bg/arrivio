-- Speed up the synchronous release drain: a freed slot is offered in the same
-- transaction as the ticket change, so these lookups run on every cancel /
-- no-show / completed / claim-swap.
--
--   slot_releases: the oldest unprocessed release of a queue (drainReleasesTx).
--   slot_watches:  the FIFO watcher list for one service (promoteNextLocked).
create index if not exists slot_releases_queue_pending_idx
  on public.slot_releases (queue_id, created_at)
  where processed_at is null;

create index if not exists slot_watches_service_fifo_idx
  on public.slot_watches (queue_id, assignment_id, armed_at)
  where active;
