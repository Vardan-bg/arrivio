-- Editorial publications deliberately have no queue/org/RSVP foreign keys.
create table public.editorial_settings (
  scope text primary key,
  enabled boolean not null default false,
  use_system_models boolean not null default false,
  daily_limit integer not null default 2 check (daily_limit between 1 and 100),
  daily_attempt_limit integer not null default 8 check (daily_attempt_limit between 1 and 500),
  updated_at timestamptz not null default now()
);
create table public.editorial_countries (
  code text primary key check (code ~ '^[A-Z]{2}$'),
  name text not null,
  population bigint check (population >= 0),
  population_year integer not null,
  quota integer not null check (quota between 1 and 20),
  locales text[] not null default array['en'],
  enabled boolean not null default true,
  last_attempted_at timestamptz
);
create table public.editorial_sources (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  label text not null,
  url text not null,
  kind text not null default 'jsonld' check (kind in ('jsonld','wikidata')),
  country_code text references public.editorial_countries(code),
  enabled boolean not null default true,
  facts_only boolean not null default true,
  last_checked_at timestamptz,
  last_result text,
  unique(scope,url)
);
create table public.editorial_providers (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  provider text not null,
  model text not null,
  encrypted_key text not null,
  enabled boolean not null default true,
  priority integer not null default 0
);
create table public.editorial_events (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  country_code text not null references public.editorial_countries(code),
  facts jsonb not null,
  category text not null default 'other',
  topic text not null default '',
  translations jsonb not null,
  status text not null default 'draft' check (status in ('draft','published','disabled')),
  warnings text[] not null default '{}',
  provider text,
  model text,
  usage jsonb,
  verified boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'published' or (published_at is not null and verified and translations ? 'en'))
);
create table public.editorial_identities (
  scope text not null,
  marker text not null,
  event_id uuid not null references public.editorial_events(id) on delete cascade,
  primary key (scope, marker)
);
create table public.editorial_event_sources (
  event_id uuid not null references public.editorial_events(id) on delete cascade,
  url text not null,
  source_id text,
  raw_facts jsonb,
  checked_at timestamptz not null default now(),
  primary key (event_id, url)
);
create table public.editorial_runs (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  country_code text,
  preview boolean not null default false,
  status text not null default 'running',
  event_id uuid references public.editorial_events(id) on delete set null,
  reason text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index editorial_events_feed on public.editorial_events(status, published_at desc);
create index editorial_runs_budget on public.editorial_runs(scope, started_at);
alter table public.editorial_settings enable row level security;
alter table public.editorial_countries enable row level security;
alter table public.editorial_sources enable row level security;
alter table public.editorial_providers enable row level security;
alter table public.editorial_events enable row level security;
alter table public.editorial_identities enable row level security;
alter table public.editorial_event_sources enable row level security;
alter table public.editorial_runs enable row level security;
-- No client writes, including admin clients. Backend enforces is_admin.
revoke all on public.editorial_settings, public.editorial_countries, public.editorial_sources,
  public.editorial_providers, public.editorial_events, public.editorial_identities,
  public.editorial_event_sources, public.editorial_runs from anon, authenticated;
grant select (id, country_code, facts, category, topic, translations, status, published_at, updated_at)
  on public.editorial_events to anon, authenticated;
create policy editorial_public_read on public.editorial_events for select to anon, authenticated
  using (status = 'published');
notify pgrst, 'reload schema';

-- Initial cycle country quotas, World Bank 2024; see editorial-countries.json.
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('AU','Australia',27194286,2024,16,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('AT','Austria',9177982,2024,13,array['en','de']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('AF','Afghanistan',42647492,2024,17,array['en','fa']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('AL','Albania',2377128,2024,9,array['en','sq']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('DZ','Algeria',46814308,2024,17,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('AD','Andorra',81938,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('AO','Angola',37885849,2024,17,array['en','pt']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('AG','Antigua and Barbuda',93772,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('AR','Argentina',45696159,2024,17,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('AM','Armenia',3033500,2024,10,array['en','hy']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BS','Bahamas, The',401283,2024,4,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BD','Bangladesh',173562364,2024,20,array['en','bn']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BB','Barbados',282467,2024,3,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BH','Bahrain',1588670,2024,8,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BY','Belarus',9132629,2024,13,array['en','ru']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BZ','Belize',417072,2024,4,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BE','Belgium',11858610,2024,14,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BJ','Benin',14462724,2024,14,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BG','Bulgaria',6441421,2024,12,array['en','bg']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BO','Bolivia',12413315,2024,14,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BA','Bosnia and Herzegovina',3164253,2024,10,array['en','bs']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BW','Botswana',2521139,2024,9,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BR','Brazil',211998573,2024,20,array['en','pt']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BN','Brunei Darussalam',462721,2024,5,array['en','ms']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BF','Burkina Faso',23548781,2024,16,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BI','Burundi',14047786,2024,14,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('BT','Bhutan',791524,2024,6,array['en','dz']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('VU','Vanuatu',327777,2024,4,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('VA','Vatican City',null,2024,1,array['en','it']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('GB','United Kingdom',69281000,2024,18,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('HU','Hungary',9562065,2024,13,array['en','hu']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('VE','Venezuela, RB',28405543,2024,16,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('VN','Viet Nam',100987686,2024,20,array['en','vi']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('GA','Gabon',2538952,2024,9,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('HT','Haiti',11772557,2024,14,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('GY','Guyana',831087,2024,6,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('GM','Gambia, The',2759988,2024,10,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('GH','Ghana',34427414,2024,17,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('GT','Guatemala',18406359,2024,15,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('GN','Guinea',14754785,2024,14,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('GW','Guinea-Bissau',2201352,2024,9,array['en','pt']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('DE','Germany',83516593,2024,19,array['en','de']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('HN','Honduras',10825703,2024,13,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('GD','Grenada',117207,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('GR','Greece',10405134,2024,13,array['en','el']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('GE','Georgia',3812518,2024,11,array['en','ka']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('DK','Denmark',5976992,2024,12,array['en','da']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CD','Congo, Dem. Rep.',109276265,2024,20,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('DJ','Djibouti',1168722,2024,7,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('DM','Dominica',66205,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('DO','Dominican Republic',11427557,2024,14,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('EG','Egypt, Arab Rep.',116538258,2024,20,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('ZM','Zambia',21314956,2024,15,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('ZW','Zimbabwe',16634373,2024,15,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('IL','Israel',10002200,2024,13,array['en','he']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('IN','India',1450935791,2024,20,array['en','hi']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('ID','Indonesia',283487931,2024,20,array['en','id']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('JO','Jordan',11552876,2024,14,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('IQ','Iraq',46042015,2024,17,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('IR','Iran, Islamic Rep.',91567738,2024,19,array['en','fa']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('IE','Ireland',5395790,2024,11,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('IS','Iceland',386506,2024,4,array['en','is']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('ES','Spain',48848840,2024,18,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('IT','Italy',58952704,2024,18,array['en','it']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('YE','Yemen, Rep.',40583164,2024,17,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CV','Cabo Verde',524877,2024,5,array['en','pt']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('KZ','Kazakhstan',20592571,2024,15,array['en','ru']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('KH','Cambodia',17638801,2024,15,array['en','km']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CM','Cameroon',29123744,2024,16,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CA','Canada',41262329,2024,17,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('QA','Qatar',2857822,2024,10,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('KE','Kenya',56432944,2024,18,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CY','Cyprus',1358282,2024,8,array['en','el']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('KG','Kyrgyz Republic',7221868,2024,12,array['en','ru']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('KI','Kiribati',134518,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CN','China',1408975000,2024,20,array['en','zh-CN']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CO','Colombia',52886363,2024,18,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('KM','Comoros',866628,2024,6,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CG','Congo, Rep.',6332961,2024,12,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CR','Costa Rica',5129910,2024,11,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CI','Cote d''Ivoire',31934230,2024,16,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CU','Cuba',10979783,2024,13,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('KW','Kuwait',4897263,2024,11,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('LA','Lao PDR',7769819,2024,12,array['en','lo']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('LV','Latvia',1866124,2024,9,array['en','lv']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('LS','Lesotho',2337423,2024,9,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('LR','Liberia',5612817,2024,12,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('LB','Lebanon',5805962,2024,12,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('LY','Libya',7381023,2024,12,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('LT','Lithuania',2888278,2024,10,array['en','lt']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('LI','Liechtenstein',40450,2024,1,array['en','de']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('LU','Luxembourg',677012,2024,6,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MU','Mauritius',1245779,2024,7,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MR','Mauritania',5169395,2024,11,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MG','Madagascar',31964956,2024,16,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MW','Malawi',21655286,2024,15,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MY','Malaysia',35557673,2024,17,array['en','ms']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('ML','Mali',24478595,2024,16,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MV','Maldives',527799,2024,5,array['en','dv']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MT','Malta',568847,2024,5,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MA','Morocco',38081173,2024,17,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MH','Marshall Islands',37548,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MX','Mexico',130861007,2024,20,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('FM','Micronesia, Fed. Sts.',113160,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MZ','Mozambique',34631766,2024,17,array['en','pt']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MD','Moldova',2402306,2024,9,array['en','ro']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MC','Monaco',38631,2024,1,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MN','Mongolia',3524788,2024,10,array['en','mn']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MM','Myanmar',54500091,2024,18,array['en','my']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('NA','Namibia',3030131,2024,10,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('NR','Naoero',11947,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('NP','Nepal',29651054,2024,16,array['en','ne']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('NE','Niger',27032412,2024,16,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('NG','Nigeria',232679478,2024,20,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('NL','Netherlands',17993485,2024,15,array['en','nl']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('NI','Nicaragua',6916140,2024,12,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('NZ','New Zealand',5290000,2024,11,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('NO','Norway',5572279,2024,12,array['en','no']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('AE','United Arab Emirates',10986400,2024,13,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('OM','Oman',5281538,2024,11,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('PK','Pakistan',251269164,2024,20,array['en','ur']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('PW','Palau',17695,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('PS','West Bank and Gaza',5289152,2024,11,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('PA','Panama',4515577,2024,11,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('PG','Papua New Guinea',10576502,2024,13,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('PY','Paraguay',6929153,2024,12,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('PE','Peru',34217848,2024,17,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('PL','Poland',36559233,2024,17,array['en','pl']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('PT','Portugal',10694681,2024,13,array['en','pt']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('RU','Russian Federation',143669648,2024,20,array['en','ru']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('RW','Rwanda',14256567,2024,14,array['en','rw']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('RO','Romania',19051804,2024,15,array['en','ro']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SV','El Salvador',6338193,2024,12,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('WS','Samoa',218019,2024,3,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SM','San Marino',33977,2024,1,array['en','it']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('ST','Sao Tome and Principe',235536,2024,3,array['en','pt']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SA','Saudi Arabia',35300280,2024,17,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('MK','North Macedonia',1824359,2024,8,array['en','mk']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SC','Seychelles',121354,2024,1,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SN','Senegal',18501984,2024,15,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('VC','St. Vincent and the Grenadines',100616,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('KN','St. Kitts and Nevis',46843,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('LC','St. Lucia',179744,2024,2,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('RS','Serbia',6586476,2024,12,array['en','sr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SG','Singapore',6036860,2024,12,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SY','Syrian Arab Republic',24672760,2024,16,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SK','Slovak Republic',5422069,2024,11,array['en','sk']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SI','Slovenia',2127400,2024,9,array['en','sl']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SB','Solomon Islands',819198,2024,6,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SO','Somalia, Fed. Rep.',19009151,2024,15,array['en','so']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SD','Sudan',50448963,2024,18,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SR','Suriname',634431,2024,6,array['en','nl']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('US','United States',340003797,2024,20,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SL','Sierra Leone',8642022,2024,13,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('TJ','Tajikistan',10590927,2024,13,array['en','ru']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('TH','Thailand',71668011,2024,19,array['en','th']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('TZ','Tanzania',68560157,2024,18,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('TL','Timor-Leste',1400638,2024,8,array['en','pt']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('TG','Togo',8406558,2024,13,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('TO','Tonga',104175,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('TT','Trinidad and Tobago',1368333,2024,8,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('TV','Tuvalu',9646,2024,1,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('TN','Tunisia',12277109,2024,14,array['en','ar']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('TM','Turkmenistan',7494498,2024,12,array['en','ru']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('TR','Turkiye',85518661,2024,19,array['en','tr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('UG','Uganda',50015092,2024,18,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('UZ','Uzbekistan',36361859,2024,17,array['en','ru']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('UA','Ukraine',37860221,2024,17,array['en','uk']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('UY','Uruguay',3386588,2024,10,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('FJ','Fiji',928784,2024,7,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('PH','Philippines',115843670,2024,20,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('FI','Finland',5619911,2024,12,array['en','fi']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('FR','France',68551653,2024,18,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('HR','Croatia',3866200,2024,11,array['en','hr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CF','Central African Republic',5330690,2024,11,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('TD','Chad',20299123,2024,15,array['en','fr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('ME','Montenegro',623525,2024,6,array['en','sr']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CZ','Czechia',10905028,2024,13,array['en','cs']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CL','Chile',19764771,2024,15,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('CH','Switzerland',9005582,2024,13,array['en','de']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SE','Sweden',10569709,2024,13,array['en','sv']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('LK','Sri Lanka',21916000,2024,15,array['en','si']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('EC','Ecuador',18135478,2024,15,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('GQ','Equatorial Guinea',1892516,2024,9,array['en','es']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('ER','Eritrea',3535603,2024,10,array['en','ti']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SZ','Eswatini',1242822,2024,7,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('EE','Estonia',1372341,2024,8,array['en','et']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('ET','Ethiopia',132059767,2024,20,array['en','am']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('ZA','South Africa',64007187,2024,18,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('KR','Korea, Rep.',51751065,2024,18,array['en','ko']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('SS','South Sudan',11943408,2024,14,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('JM','Jamaica',2839175,2024,10,array['en']);
insert into public.editorial_countries(code,name,population,population_year,quota,locales) values ('JP','Japan',123975371,2024,20,array['en','ja']);
