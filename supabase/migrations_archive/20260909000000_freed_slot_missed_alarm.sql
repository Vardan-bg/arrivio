-- Freed-slot alerts: alarm re-push, manual extend, and the "missed" state.
--
--   slot_offers.last_notified_at
--     Drives the persistent (re-alert) push: the pass re-sends the offer every
--     REPEAT minutes until it is claimed/declined/expired.
--
--   slot_watches.missed_at
--     Set when the watch's offer expires unclaimed. The watch is deactivated but
--     still shown under "My alerts" (until its range passes) so the user can
--     reopen and re-arm it.
--
--   slot_watches.armed_at
--     FIFO key. A re-armed watch rejoins at the tail (armed_at = now()), and a
--     watch is only excluded from a freeslot it was already offered *since*
--     arming — so re-arming can win the same slot again.
alter table slot_offers
  add column if not exists last_notified_at timestamptz;

alter table slot_watches add column if not exists missed_at timestamptz;
alter table slot_watches add column if not exists armed_at timestamptz;
update slot_watches set armed_at = created_at where armed_at is null;
alter table slot_watches alter column armed_at set default now();
alter table slot_watches alter column armed_at set not null;

create index if not exists slot_offers_repush_idx
  on slot_offers (last_notified_at)
  where status = 'pending';
