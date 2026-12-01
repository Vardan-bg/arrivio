-- The 2027 buyer guides and the editorial hub are indexable public pages, but
-- they were only reachable through code defaults / editorial rows, so they did
-- not appear in the admin Indexing panel and could not be toggled. Seed them as
-- normal static routes (idempotent; the sitemap already lists the exported
-- pages).
insert into public.static_route_indexing (route_id) values
  ('static:/news'),
  ('static:/best/'),
  ('static:/best/queue-management-2027'),
  ('static:/best/appointment-booking-2027'),
  ('static:/best/event-registration-2027'),
  ('static:/best/waitwhile-alternatives-2027'),
  ('static:/best/qminder-alternatives-2027')
on conflict (route_id) do nothing;
