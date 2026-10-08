alter table queues
  add column if not exists cover_image_url text,
  add column if not exists featured_until timestamptz;

comment on column queues.cover_image_url is
  'Public URL of the queue/event cover image (storage bucket queue-covers).';
comment on column queues.featured_until is
  'Reserved for future paid/premium featured placement in discovery feeds. NULL = not featured. NOTHING writes this yet; the events feed orders by it so activation needs no schema change (see DISCOVERY_PLAN.md section 10, TASKS.md section L).';
