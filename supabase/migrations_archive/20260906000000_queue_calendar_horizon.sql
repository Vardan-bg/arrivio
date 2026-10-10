-- How far into the future a queue's booking calendar extends.
--
-- The booking date step used to hard-code 14 days. Owners choose the horizon:
--   month   = 30 days
--   quarter = 90 days
--   year    = 365 days
-- The client maps the enum to a day count; the column is just the choice.

alter table queues
  add column if not exists calendar_horizon text not null default 'month';

do $$ begin
  alter table queues add constraint queues_calendar_horizon_check
    check (calendar_horizon in ('month', 'quarter', 'year'));
exception when duplicate_object then null; end $$;
