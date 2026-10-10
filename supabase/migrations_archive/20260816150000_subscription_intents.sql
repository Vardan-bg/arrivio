-- Subscription payment intents reuse the payment_intents table.
-- Add an org/plan discriminator and allow queue_id to be null for
-- subscription intents (ticket intents still require queue_id).
alter table payment_intents
  add column if not exists org_id uuid references organizations (id) on delete cascade,
  add column if not exists plan_id text;

alter table payment_intents
  alter column queue_id drop not null,
  add constraint payment_intents_kind_check
    check (
      (queue_id is not null and org_id is null and plan_id is null)
      or
      (queue_id is null and org_id is not null and plan_id is not null)
    );

create index if not exists payment_intents_org_id_idx on payment_intents (org_id);
