alter table public.queues add column if not exists monitor_sound text not null default 'notification-announcement';
