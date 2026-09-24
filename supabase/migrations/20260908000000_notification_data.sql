-- Freed-slot push notifications carry routing data so tapping one can open the
-- watch screen (with the offer) directly.
alter table notifications
  add column if not exists data jsonb not null default '{}'::jsonb;
