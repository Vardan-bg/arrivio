-- Null expiry means access remains valid until explicitly revoked or owner credentials change.
alter table public.queue_device_sessions alter column expires_at drop not null;
