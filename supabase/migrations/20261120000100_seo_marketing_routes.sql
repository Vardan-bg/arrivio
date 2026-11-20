-- Public marketing pages that target the queue / booking / event-registration
-- intents. They are exported for every locale and appear in the static
-- sitemaps; register them so the admin SEO panel can still toggle them.
insert into public.static_route_indexing (route_id)
values
  ('static:/queue-management'),
  ('static:/appointment-booking'),
  ('static:/event-registration'),
  ('static:/pricing'),
  ('static:/solutions'),
  ('static:/solutions/healthcare'),
  ('static:/solutions/beauty'),
  ('static:/solutions/restaurants'),
  ('static:/solutions/retail'),
  ('static:/solutions/government'),
  ('static:/about'),
  ('static:/help'),
  ('static:/download')
on conflict (route_id) do nothing;
