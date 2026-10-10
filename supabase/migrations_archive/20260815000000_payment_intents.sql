-- Server-owned payment intents for the Ameria vPOS redirect flow.
-- Written only by the backend (direct PostgreSQL connection, RLS bypassed).
-- The client never reads/writes this table directly; it polls the backend
-- /api/payments/status/:orderId endpoint instead.

create table if not exists payment_intents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  queue_id uuid not null references queues (id) on delete cascade,
  assignment_id uuid references queue_assignments (id) on delete set null,
  slot_start timestamptz,
  slot_end timestamptz,
  platform text not null default 'web' check (platform in ('web', 'native')),
  amount numeric(10, 2) not null check (amount > 0),
  currency text not null default 'AMD',
  order_id bigint not null unique,
  payment_id text,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'completed', 'failed')),
  ticket_id uuid references tickets (id) on delete set null,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index payment_intents_user_id_idx on payment_intents (user_id);
create index payment_intents_queue_id_idx on payment_intents (queue_id);

create trigger payment_intents_set_updated_at
  before update on payment_intents
  for each row execute function set_updated_at();

-- Enable RLS with no policies: PostgREST access denied for anon/authenticated.
-- The backend connects directly with service credentials and bypasses RLS.
alter table payment_intents enable row level security;

-- Ameria OrderID allocation. Sandbox range is 4542001-4543000; for live,
-- re-set the sequence start to the live range (e.g. 100000000).
create sequence if not exists ameria_order_id_seq start with 4542001;
