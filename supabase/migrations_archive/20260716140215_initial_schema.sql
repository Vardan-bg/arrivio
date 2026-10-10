-- Arrivio initial schema
-- Core domain: organizations -> queues (mode: queue | booking | attendance)
-- -> categories (self-referential tree) -> tickets (unified entry across modes)
-- Roles live as flags on profiles (a user can be client + operator + owner + admin).

-- ---------------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------------
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type queue_mode as enum ('queue', 'booking', 'attendance');
create type queue_status as enum ('active', 'paused', 'closed');
create type verification_method as enum ('none', 'qr', 'geolocation', 'otp');
create type ticket_status as enum (
  'pending',
  'called',
  'in_progress',
  'completed',
  'cancelled',
  'no_show'
);
create type invitation_status as enum ('pending', 'accepted', 'expired', 'revoked');

-- ---------------------------------------------------------------------------
-- Helper: shared updated_at trigger
-- ---------------------------------------------------------------------------
create function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles (1:1 extension of auth.users)
-- ---------------------------------------------------------------------------
create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  first_name text,
  last_name text,
  phone text,
  avatar_url text,
  locale text not null default 'en',
  is_queue_owner boolean not null default false,
  is_operator boolean not null default false,
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on profiles
  for each row execute function set_updated_at();

-- Auto-create a profile row whenever a new auth user signs up.
create function handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, first_name, last_name)
  values (
    new.id,
    new.raw_user_meta_data ->> 'first_name',
    new.raw_user_meta_data ->> 'last_name'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- ---------------------------------------------------------------------------
-- organizations
-- ---------------------------------------------------------------------------
create table organizations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles (id) on delete cascade,
  name text not null,
  description text,
  address text,
  logo_svg text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index organizations_owner_id_idx on organizations (owner_id);

create trigger organizations_set_updated_at
  before update on organizations
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- queues (the "one primitive, three modes" entity)
-- ---------------------------------------------------------------------------
create table queues (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations (id) on delete cascade,
  owner_id uuid not null references profiles (id) on delete cascade,
  name text not null,
  description text,
  mode queue_mode not null,
  status queue_status not null default 'active',
  capacity integer,
  verification_method verification_method not null default 'none',
  country text,
  city text,
  address text,
  latitude double precision,
  longitude double precision,
  working_hours jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint queues_capacity_positive check (capacity is null or capacity > 0)
);

create index queues_organization_id_idx on queues (organization_id);
create index queues_owner_id_idx on queues (owner_id);
create index queues_status_idx on queues (status);
create index queues_country_city_idx on queues (country, city);

create trigger queues_set_updated_at
  before update on queues
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- categories (infinite-nesting tree per queue)
-- ---------------------------------------------------------------------------
create table categories (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references queues (id) on delete cascade,
  parent_id uuid references categories (id) on delete set null,
  name text not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index categories_queue_id_idx on categories (queue_id);
create index categories_parent_id_idx on categories (parent_id);

create trigger categories_set_updated_at
  before update on categories
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- queue_operators (membership: who can operate a queue)
-- ---------------------------------------------------------------------------
create table queue_operators (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references queues (id) on delete cascade,
  operator_id uuid not null references profiles (id) on delete cascade,
  invited_by uuid references profiles (id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (queue_id, operator_id)
);

create index queue_operators_queue_id_idx on queue_operators (queue_id);
create index queue_operators_operator_id_idx on queue_operators (operator_id);

-- ---------------------------------------------------------------------------
-- operator_categories (many-to-many: operator <-> category, scoped by queue)
-- ---------------------------------------------------------------------------
create table operator_categories (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references queues (id) on delete cascade,
  operator_id uuid not null references profiles (id) on delete cascade,
  category_id uuid not null references categories (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (operator_id, category_id, queue_id)
);

create index operator_categories_queue_id_idx on operator_categories (queue_id);
create index operator_categories_operator_id_idx on operator_categories (operator_id);
create index operator_categories_category_id_idx on operator_categories (category_id);

-- ---------------------------------------------------------------------------
-- operator_invitations (invite-only operator onboarding)
-- ---------------------------------------------------------------------------
create table operator_invitations (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references queues (id) on delete cascade,
  email text not null,
  token uuid not null default gen_random_uuid(),
  invited_by uuid not null references profiles (id) on delete cascade,
  status invitation_status not null default 'pending',
  used_by uuid references profiles (id) on delete set null,
  expires_at timestamptz not null default (now() + interval '7 days'),
  used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (token)
);

create index operator_invitations_queue_id_idx on operator_invitations (queue_id);
create index operator_invitations_email_idx on operator_invitations (email);

-- ---------------------------------------------------------------------------
-- tickets (unified entry across queue / booking / attendance modes)
--   queue mode:      position is used, slot_* stay null
--   booking mode:    slot_start/slot_end used, position stays null
--   attendance mode: checked_in_at used for roster check-in
-- ---------------------------------------------------------------------------
create table tickets (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references queues (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  category_id uuid references categories (id) on delete set null,
  status ticket_status not null default 'pending',
  position integer,
  slot_start timestamptz,
  slot_end timestamptz,
  checked_in_at timestamptz,
  verification_method verification_method not null default 'none',
  confirmation_code text,
  booking_time timestamptz not null default now(),
  service_start_time timestamptz,
  completion_time timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tickets_slot_range check (slot_start is null or slot_end is null or slot_end > slot_start)
);

create index tickets_queue_id_idx on tickets (queue_id);
create index tickets_user_id_idx on tickets (user_id);
create index tickets_category_id_idx on tickets (category_id);
create index tickets_status_idx on tickets (status);
create index tickets_queue_status_idx on tickets (queue_id, status);

create trigger tickets_set_updated_at
  before update on tickets
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- notifications
-- ---------------------------------------------------------------------------
create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  ticket_id uuid references tickets (id) on delete cascade,
  type text not null,
  status text not null default 'pending',
  content text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_user_id_idx on notifications (user_id);
create index notifications_ticket_id_idx on notifications (ticket_id);

-- ---------------------------------------------------------------------------
-- analytics_snapshots (periodic aggregates per queue)
-- ---------------------------------------------------------------------------
create table analytics_snapshots (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references queues (id) on delete cascade,
  completed_count integer not null default 0,
  avg_wait_seconds integer,
  max_wait_seconds integer,
  min_wait_seconds integer,
  recorded_at timestamptz not null default now()
);

create index analytics_snapshots_queue_id_idx on analytics_snapshots (queue_id);
create index analytics_snapshots_recorded_at_idx on analytics_snapshots (recorded_at);
