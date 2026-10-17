-- One scheduled occurrence per queue and start instant.
--
-- The date editor (multi-date picker + weekly/monthly/yearly recurrence) can
-- submit the same date twice: a double click, an overlapping recurrence, or
-- two tabs. The unique index makes the date insert idempotent
-- (`on conflict ... do nothing`) and keeps a duplicated date out of the
-- RSVP roster. Cancelled rows are excluded from the constraint so a date can
-- be re-scheduled after it was called off.
create unique index if not exists attendance_occurrences_queue_start_active_uidx
  on public.attendance_occurrences (queue_id, starts_at)
  where status <> 'cancelled';
