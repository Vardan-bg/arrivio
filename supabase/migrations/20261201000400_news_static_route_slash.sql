-- `/en/news` 308-redirects to `/en/news/` on the host, so the canonical and
-- sitemap must use the trailing-slash URL. Keep the admin toggle on that key.
insert into public.static_route_indexing (route_id) values ('static:/news/')
on conflict (route_id) do nothing;

delete from public.static_route_indexing where route_id = 'static:/news';
