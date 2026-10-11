-- Make every indexable static route toggleable in the SEO admin, including the
-- category pages (which the sitemap script now reads from this table instead of
-- a hardcoded list).

insert into public.static_route_indexing (route_id)
values
  ('static:/browse/healthcare'),
  ('static:/browse/government'),
  ('static:/browse/finance'),
  ('static:/browse/education'),
  ('static:/browse/retail'),
  ('static:/browse/food'),
  ('static:/browse/entertainment'),
  ('static:/browse/sports'),
  ('static:/browse/hobbies'),
  ('static:/browse/business'),
  ('static:/browse/community'),
  ('static:/browse/transport'),
  ('static:/browse/customer_service'),
  ('static:/browse/other')
on conflict (route_id) do nothing;
