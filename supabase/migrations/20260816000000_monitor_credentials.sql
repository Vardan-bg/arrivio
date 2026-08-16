-- Monitor passwords are no longer stored (security fix: plaintext passwords
-- lived in queue_monitors.password and were readable via RPC). Backend creates
-- the GoTrue auth user and returns credentials once; only email is persisted.
alter table public.queue_monitors drop column if exists password;

drop function if exists public.get_queue_monitor_credentials(p_queue_id uuid);