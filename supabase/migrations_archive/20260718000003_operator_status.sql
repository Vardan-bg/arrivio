alter table queue_operators add column if not exists status text not null default 'active';

update queue_operators set status = case when is_active then 'active' else 'disabled' end;

alter table queue_operators drop column is_active;

create or replace function redeem_invitation(p_token uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invitation operator_invitations%rowtype;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Must be authenticated to redeem an invitation';
  end if;

  select * into v_invitation
  from operator_invitations
  where token = p_token
    and status = 'pending'
    and expires_at > now()
  for update;

  if not found then
    raise exception 'Invitation not found, already used, or expired';
  end if;

  update operator_invitations
  set status = 'accepted', used_by = v_user_id, used_at = now()
  where id = v_invitation.id;

  insert into queue_operators (queue_id, operator_id, invited_by, status)
  values (v_invitation.queue_id, v_user_id, v_invitation.invited_by, 'active')
  on conflict (queue_id, operator_id) do update set status = 'active';

  update profiles set is_operator = true where id = v_user_id;

  return v_invitation.queue_id;
end;
$$;
