-- Expand only: old intents retain the single-stage contract.
alter table public.payment_intents
  add column payment_flow text not null default 'single' check (payment_flow in ('single', 'two_step')),
  add column authorized_amount numeric check (authorized_amount > 0),
  add column location_country_code text,
  add column issuer_country text,
  add column capture_requested_at timestamptz,
  add column cancel_requested_at timestamptz,
  add column refund_requested_at timestamptz,
  add column confirmed_at timestamptz,
  add column released_at timestamptz,
  add column reconcile_after timestamptz,
  add column expires_at timestamptz;
alter table public.payment_intents drop constraint payment_intents_status_check;
alter table public.payment_intents add constraint payment_intents_status_check
  check (status in ('pending', 'processing', 'authorized', 'completed', 'failed'));
alter table public.payment_intents add constraint payment_intents_hold_limit_check
  check (payment_flow = 'single' or (authorized_amount is not null and amount <= authorized_amount and expires_at is not null));
create index payment_intents_reconcile_idx on public.payment_intents (reconcile_after, created_at)
  where payment_flow = 'two_step' and status in ('pending', 'processing', 'authorized');
comment on column public.payment_intents.capture_requested_at is 'Durable before capture: uncertain capture is reconciled by status, never blindly repeated.';
-- Rollback: stop new two-step starts and drain/reconcile all outstanding two-step
-- intents before running old application code. Retain columns and audit data.
