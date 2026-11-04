-- Service-less queues support the same anonymous walk-in flow as the original terminal.
alter table public.queue_device_operations alter column service_id drop not null;
