-- Public legal pages are crawlable and appear in the static sitemaps. Register
-- them with the same admin-controlled indexing panel as the other static
-- routes; an operator can still set is_indexable = false.
insert into public.static_route_indexing (route_id)
values
  ('static:/legal'),
  ('static:/legal/privacy'),
  ('static:/legal/terms'),
  ('static:/legal/cookies'),
  ('static:/legal/registration'),
  ('static:/legal/subscriptions'),
  ('static:/legal/account-deletion')
on conflict (route_id) do nothing;
