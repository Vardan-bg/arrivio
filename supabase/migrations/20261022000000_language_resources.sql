-- Runtime UI locale resources (source of truth for the generated locale JSON).
--
-- The admin "Translate UI" flow generates a locale JSON per language. It is
-- stored here (source), then published as versioned files to the public
-- `locales` Storage bucket (delivery). The app loads them at runtime and the
-- static SEO export fetches them at build time. Public read (UI strings only);
-- writes are backend-only.

create table if not exists public.language_resources (
  code text primary key references public.languages(code) on delete cascade on update cascade,
  data jsonb not null,
  version text not null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.language_resources enable row level security;

drop policy if exists language_resources_select_public on public.language_resources;
create policy language_resources_select_public on public.language_resources
  for select using (true);
