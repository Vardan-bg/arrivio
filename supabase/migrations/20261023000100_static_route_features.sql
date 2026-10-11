-- Public subscription-features pages are indexable marketing pages (moved out
-- of the gated `(app)` area). Register them so the admin can toggle them.

insert into public.static_route_indexing (route_id)
values
  ('static:/features'),
  ('static:/features/consumer'),
  ('static:/features/owner')
on conflict (route_id) do nothing;
