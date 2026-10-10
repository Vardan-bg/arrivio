-- Queue timezone: hour-of-day / day-of-week aggregation must be computed in the
-- queue's own zone, not UTC. IANA name; UTC fallback until set from the location.
--
-- Postgres forbids a subquery in a CHECK constraint, so the IANA validity is
-- enforced at the backend boundary (validated `tz-lookup` value on create/update)
-- and defensively in the forecast query (`at time zone` falls back to UTC).
alter table queues
  add column if not exists timezone text not null default 'UTC';
