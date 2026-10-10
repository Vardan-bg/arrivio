-- J1 — smart reminders.
--
-- Two pieces:
--  1. `device_tokens` — where to reach a person when the app is closed (Expo
--     push token on Android/iOS). SMS/WhatsApp fall through the same notify
--     layer later but need no per-device row.
--  2. `notifications` becomes an outbox: each reminder is written once (keyed by
--     the idempotency tuple below) and dispatched by a scheduler, so a restart
--     or a double scan cannot send the same reminder twice.
--
-- `notifications` already existed (empty, unused); this extends it in place
-- rather than adding a parallel table.

create table if not exists device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  -- Expo push token (ExponentPushToken[...] / ExpoPushToken[...]).
  token text not null unique,
  platform text not null default 'android' check (platform in ('android', 'ios', 'web')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists device_tokens_user_id_idx on device_tokens (user_id);

alter table device_tokens enable row level security;
-- Backend-only (like payment_intents): no policies → PostgREST denies; the
-- scheduler and the device-token route run with the service connection.

-- Outbox columns. `content` stays the human body; `title` is the push title.
alter table notifications
  add column if not exists title text,
  add column if not exists channel text not null default 'push',
  add column if not exists sent_error text,
  add column if not exists dispatched_at timestamptz,
  -- Idempotency: which reminder this row is, for which ticket and offset, so a
  -- repeated scan inserts nothing. Null for ad-hoc notifications.
  add column if not exists dedupe_key text;

do $$ begin
  alter table notifications add constraint notifications_channel_check
    check (channel in ('push', 'sms', 'whatsapp', 'email'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table notifications add constraint notifications_status_check
    check (status in ('pending', 'sent', 'failed', 'skipped'));
exception when duplicate_object then null; end $$;

-- Idempotent enqueue. NULLs do not conflict in Postgres, so ad-hoc rows with no
-- dedupe key are unaffected by this unique index.
create unique index if not exists notifications_dedupe_key_uidx
  on notifications (dedupe_key);

-- The scheduler polls `status='pending'`; keep that cheap.
create index if not exists notifications_pending_idx
  on notifications (created_at) where status = 'pending';
