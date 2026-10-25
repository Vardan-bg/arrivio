-- User-wide support language; anonymous visitors use an opaque device subject.
-- Additive: old application versions ignore this table. Roll back code without dropping preferences.
create table public.support_language_preferences (
  subject_key text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  app_locale text not null default 'en' check (app_locale ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  locale text check (locale is null or locale ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  first_speaker text check (first_speaker in ('user','bot')),
  updated_at timestamptz not null default now()
);
create unique index support_language_user on public.support_language_preferences(user_id) where user_id is not null;
alter table public.support_language_preferences enable row level security;
revoke all on public.support_language_preferences from anon, authenticated;
