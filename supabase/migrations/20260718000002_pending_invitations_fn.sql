create or replace function get_pending_invitations(p_email text)
returns table (
  id uuid,
  queue_id uuid,
  queue_name text,
  org_name text,
  invited_by_name text,
  token uuid,
  created_at timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  select
    oi.id,
    oi.queue_id,
    q.name,
    o.name,
    p.first_name || ' ' || p.last_name,
    oi.token,
    oi.created_at
  from operator_invitations oi
  join queues q on q.id = oi.queue_id
  join organizations o on o.id = q.organization_id
  left join profiles p on p.id = oi.invited_by
  where oi.email = p_email
    and oi.status = 'pending'
    and oi.expires_at > now()
  order by oi.created_at desc;
$$;

grant execute on function get_pending_invitations(text) to authenticated;
