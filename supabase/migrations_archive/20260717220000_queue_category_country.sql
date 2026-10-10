alter table queues
  add column category text not null default 'other',
  add column country_code text;

create index queues_category_idx on queues (category);
