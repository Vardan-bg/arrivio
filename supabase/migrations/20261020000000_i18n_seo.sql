-- Multilingual content + automated SEO foundation.
--
-- Adds: a languages registry, per-entity default content language, translation
-- tables for user-authored text (canonical columns stay as the default-language
-- fast path), and the indexing flags used by the SEO admin surface.
--
-- Existing entities keep working with zero translation rows: canonical columns
-- already hold the default-language text.

-- ---------------------------------------------------------------------------
-- Languages registry. Seeded with the default set; admins may add more.
-- `en` is the app/site default.
-- ---------------------------------------------------------------------------
create table if not exists public.languages (
  code text primary key,             -- BCP-47 tag, e.g. 'en', 'zh-CN', 'hy'
  english_name text not null,
  native_name text not null,
  flag text,                         -- emoji, display only
  rtl boolean not null default false,
  enabled boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now()
);

alter table public.languages enable row level security;

-- Public read (the UI and the SEO build need the list); writes are backend-only.
drop policy if exists languages_select_public on public.languages;
create policy languages_select_public on public.languages for select using (true);

insert into public.languages (code, english_name, native_name, flag, rtl, sort_order) values
  ('en',    'English',            'English',            '🇬🇧', false, 10),
  ('zh-CN', 'Chinese (Simplified)','中文 (简体)',         '🇨🇳', false, 20),
  ('hi',    'Hindi',              'हिन्दी',               '🇮🇳', false, 30),
  ('es',    'Spanish',            'Español',            '🇪🇸', false, 40),
  ('ar',    'Arabic',             'العربية',             '🇸🇦', true,  50),
  ('fr',    'French',             'Français',           '🇫🇷', false, 60),
  ('bn',    'Bengali',            'বাংলা',                '🇧🇩', false, 70),
  ('pt',    'Portuguese',         'Português',          '🇵🇹', false, 80),
  ('id',    'Indonesian',         'Bahasa Indonesia',   '🇮🇩', false, 90),
  ('ur',    'Urdu',               'اردو',                '🇵🇰', true,  100),
  ('ru',    'Russian',            'Русский',            '🇷🇺', false, 110),
  ('de',    'German',             'Deutsch',            '🇩🇪', false, 120),
  ('ja',    'Japanese',           '日本語',               '🇯🇵', false, 130),
  ('vi',    'Vietnamese',         'Tiếng Việt',         '🇻🇳', false, 140),
  ('tr',    'Turkish',            'Türkçe',             '🇹🇷', false, 150),
  ('ko',    'Korean',             '한국어',               '🇰🇷', false, 160),
  ('it',    'Italian',            'Italiano',           '🇮🇹', false, 170),
  ('th',    'Thai',               'ไทย',                 '🇹🇭', false, 180),
  ('fa',    'Persian',            'فارسی',               '🇮🇷', true,  190),
  ('pl',    'Polish',             'Polski',             '🇵🇱', false, 200),
  ('nl',    'Dutch',              'Nederlands',         '🇳🇱', false, 210),
  ('sv',    'Swedish',            'Svenska',            '🇸🇪', false, 220),
  ('da',    'Danish',             'Dansk',              '🇩🇰', false, 230),
  ('no',    'Norwegian',          'Norsk',              '🇳🇴', false, 240),
  ('fi',    'Finnish',            'Suomi',              '🇫🇮', false, 250),
  ('he',    'Hebrew',             'עברית',               '🇮🇱', true,  260),
  ('cs',    'Czech',              'Čeština',            '🇨🇿', false, 270),
  ('ro',    'Romanian',           'Română',             '🇷🇴', false, 280),
  ('uk',    'Ukrainian',          'Українська',         '🇺🇦', false, 290),
  ('ms',    'Malay',              'Bahasa Melayu',      '🇲🇾', false, 300),
  ('fil',   'Filipino',           'Filipino',           '🇵🇭', false, 310),
  ('sw',    'Swahili',            'Kiswahili',          '🇰🇪', false, 320),
  ('ta',    'Tamil',              'தமிழ்',                '🇮🇳', false, 330),
  ('te',    'Telugu',             'తెలుగు',               '🇮🇳', false, 340),
  ('mr',    'Marathi',            'मराठी',                '🇮🇳', false, 350),
  ('ha',    'Hausa',              'Hausa',              '🇳🇬', false, 360),
  ('am',    'Amharic',            'አማርኛ',                '🇪🇹', false, 370),
  ('hu',    'Hungarian',          'Magyar',             '🇭🇺', false, 380),
  ('el',    'Greek',              'Ελληνικά',           '🇬🇷', false, 390),
  ('hy',    'Armenian',           'Հայերեն',             '🇦🇲', false, 400)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- Default content language per translatable entity.
-- ---------------------------------------------------------------------------
alter table public.organizations add column if not exists default_locale text not null default 'en';
alter table public.queues        add column if not exists default_locale text not null default 'en';

alter table public.organizations
  drop constraint if exists organizations_default_locale_fk;
alter table public.organizations
  add constraint organizations_default_locale_fk foreign key (default_locale)
  references public.languages(code) on update cascade; -- no cascade delete: a language in use can't vanish

alter table public.queues
  drop constraint if exists queues_default_locale_fk;
alter table public.queues
  add constraint queues_default_locale_fk foreign key (default_locale)
  references public.languages(code) on update cascade;

-- ---------------------------------------------------------------------------
-- Translations. One row per (entity, locale) for locales OTHER than the
-- entity's default_locale. `field_hashes` records the source value hash at the
-- last translation, so changed fields can be detected without a workflow.
-- ---------------------------------------------------------------------------
create table if not exists public.organization_translations (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  locale text not null references public.languages(code) on update cascade,
  name text,
  description text,
  address text,
  field_hashes jsonb not null default '{}',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (organization_id, locale)
);

create table if not exists public.queue_translations (
  queue_id uuid not null references public.queues(id) on delete cascade,
  locale text not null references public.languages(code) on update cascade,
  name text,
  description text,
  field_hashes jsonb not null default '{}',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (queue_id, locale)
);

create table if not exists public.queue_assignment_translations (
  assignment_id uuid not null references public.queue_assignments(id) on delete cascade,
  locale text not null references public.languages(code) on update cascade,
  name text,
  description text,
  field_hashes jsonb not null default '{}',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (assignment_id, locale)
);

create table if not exists public.category_translations (
  category_id uuid not null references public.categories(id) on delete cascade,
  locale text not null references public.languages(code) on update cascade,
  name text,
  description text,
  field_hashes jsonb not null default '{}',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (category_id, locale)
);

alter table public.organization_translations    enable row level security;
alter table public.queue_translations           enable row level security;
alter table public.queue_assignment_translations enable row level security;
alter table public.category_translations        enable row level security;

-- Public read (crawlers/anon need translated public content); owner/admin write.
drop policy if exists org_translations_select_public on public.organization_translations;
create policy org_translations_select_public on public.organization_translations
  for select using (true);
drop policy if exists org_translations_write_owner on public.organization_translations;
create policy org_translations_write_owner on public.organization_translations
  for all using (exists (
    select 1 from public.organizations o
    where o.id = organization_id and (o.owner_id = auth.uid() or public.is_admin())
  )) with check (exists (
    select 1 from public.organizations o
    where o.id = organization_id and (o.owner_id = auth.uid() or public.is_admin())
  ));

drop policy if exists queue_translations_select_public on public.queue_translations;
create policy queue_translations_select_public on public.queue_translations
  for select using (true);
drop policy if exists queue_translations_write_staff on public.queue_translations;
create policy queue_translations_write_staff on public.queue_translations
  for all using (public.is_queue_owner(queue_id) or public.is_admin())
  with check (public.is_queue_owner(queue_id) or public.is_admin());

drop policy if exists assignment_translations_select_public on public.queue_assignment_translations;
create policy assignment_translations_select_public on public.queue_assignment_translations
  for select using (true);
drop policy if exists assignment_translations_write_staff on public.queue_assignment_translations;
create policy assignment_translations_write_staff on public.queue_assignment_translations
  for all using (exists (
    select 1 from public.queue_assignments a
    where a.id = assignment_id and (public.is_queue_owner(a.queue_id) or public.is_admin())
  )) with check (exists (
    select 1 from public.queue_assignments a
    where a.id = assignment_id and (public.is_queue_owner(a.queue_id) or public.is_admin())
  ));

drop policy if exists category_translations_select_public on public.category_translations;
create policy category_translations_select_public on public.category_translations
  for select using (true);
drop policy if exists category_translations_write_owner on public.category_translations;
create policy category_translations_write_owner on public.category_translations
  for all using (exists (
    select 1 from public.categories c
    where c.id = category_id and (public.is_queue_owner(c.queue_id) or public.is_admin())
  )) with check (exists (
    select 1 from public.categories c
    where c.id = category_id and (public.is_queue_owner(c.queue_id) or public.is_admin())
  ));

-- ---------------------------------------------------------------------------
-- Search-engine indexing. One flag per logical page: a column on dynamic
-- entities (events inherit their queue) and a tiny table for static routes.
-- ---------------------------------------------------------------------------
alter table public.organizations add column if not exists is_indexable boolean not null default true;
alter table public.queues        add column if not exists is_indexable boolean not null default true;

create table if not exists public.static_route_indexing (
  route_id text primary key,          -- e.g. 'static:/' or 'static:/browse'
  is_indexable boolean not null default true,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.static_route_indexing enable row level security;

drop policy if exists static_route_indexing_select_public on public.static_route_indexing;
create policy static_route_indexing_select_public on public.static_route_indexing
  for select using (true);
drop policy if exists static_route_indexing_write_admin on public.static_route_indexing;
create policy static_route_indexing_write_admin on public.static_route_indexing
  for all using (public.is_admin()) with check (public.is_admin());

-- Seed the static public routes we ship. `on conflict do nothing` keeps admin edits.
insert into public.static_route_indexing (route_id) values
  ('static:/'),
  ('static:/browse')
on conflict (route_id) do nothing;
