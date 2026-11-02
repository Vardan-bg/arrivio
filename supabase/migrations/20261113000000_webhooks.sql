-- N8: organizer webhook endpoints and durable delivery log. A delivery is
-- claimed atomically, signed at send time and retried with backoff. The secret
-- is encrypted at rest and returned only on creation/rotation.
create table public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  url text not null check (char_length(url) between 8 and 2000),
  description text check (description is null or char_length(description) <= 200),
  events text[] not null check (
    cardinality(events) between 1 and 5
    and events <@ array[
      'booking.created', 'booking.cancelled', 'attendance.registered',
      'attendance.checked_in', 'waitlist.slot_filled'
    ]::text[]
  ),
  secret_encrypted text not null,
  status text not null default 'active' check (status in ('active', 'paused')),
  last_success_at timestamptz,
  last_failure_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index webhook_endpoints_owner_idx on public.webhook_endpoints (owner_id, created_at desc);

create table public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  endpoint_id uuid not null references public.webhook_endpoints(id) on delete cascade,
  event_id uuid not null,
  event_type text not null,
  payload jsonb not null,
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'sent', 'failed', 'dead')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  delivered_at timestamptz,
  response_status integer,
  last_error text,
  created_at timestamptz not null default now(),
  unique (endpoint_id, event_id)
);
create index webhook_deliveries_due_idx
  on public.webhook_deliveries (next_attempt_at)
  where status in ('pending', 'failed');
create index webhook_deliveries_endpoint_idx
  on public.webhook_deliveries (endpoint_id, created_at desc);

alter table public.webhook_endpoints enable row level security;
alter table public.webhook_deliveries enable row level security;
revoke all on public.webhook_endpoints from anon, authenticated;
revoke all on public.webhook_deliveries from anon, authenticated;
notify pgrst, 'reload schema';
