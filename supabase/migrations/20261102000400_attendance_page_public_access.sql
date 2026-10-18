-- Match the crawlable event surface. Direct unlisted links continue through
-- the attendance API, but anonymous collection/export reads must not list them.
alter policy attendance_page_public_read on public.attendance_page_publications
  using (exists (select 1 from public.queues q
    join public.organizations o on o.id = q.organization_id
    where q.id = queue_id and q.mode = 'attendance' and q.status = 'active'
      and q.visibility = 'listed' and o.status = 'confirmed'));
notify pgrst, 'reload schema';
