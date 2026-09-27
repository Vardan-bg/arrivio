-- Freed-slot alerts: per-alert opt-out for the repeating alarm.
--
--   slot_watches.re_alert (default true)
--     When false, repushOffers() skips this watch's pending offer, so it is
--     pushed once (the initial offer) but not re-alerted every
--     FREED_SLOT_REPUSH_MINUTES. Toggled from the claim page.
alter table slot_watches
  add column if not exists re_alert boolean not null default true;
