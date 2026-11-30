-- One provider can now have multiple connections (e.g. two OpenCode Go
-- models). `slug` is the stable chain id; the provider family stays in
-- `provider`. Existing rows keep their provider as the slug.
alter table public.ai_connections add column slug text;

update public.ai_connections set slug = provider where slug is null;

alter table public.ai_connections alter column slug set not null;

alter table public.ai_connections
  drop constraint if exists ai_connections_kind_provider_key;

alter table public.ai_connections
  add constraint ai_connections_kind_slug_key unique (kind, slug);
