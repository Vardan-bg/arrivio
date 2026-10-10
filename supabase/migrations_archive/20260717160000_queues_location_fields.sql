alter table queues
  add column postcode text,
  add column state_region text;

create index queues_postcode_idx on queues (postcode);
