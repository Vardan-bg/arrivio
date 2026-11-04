-- Expand-only: older application versions can continue to read/write shifts.
-- Organization shifts keep their organization scope; this is only their clock context.
alter table public.operator_shifts add column work_queue_id uuid references public.queues(id) on delete set null;
update public.operator_shifts set work_queue_id=queue_id where queue_id is not null;
comment on column public.operator_shifts.work_queue_id is 'Queue whose timezone defines automatic end of this shift. Legacy organization shifts without context use the latest of their queue day boundaries.';
