-- Organization review is a platform action, not a direct owner write.
create function public.protect_org_review() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
  if current_user in ('anon','authenticated') then
    if (tg_op='INSERT' and (new.status<>'draft' or new.submitted_at is not null or new.reviewed_at is not null or new.review_note is not null))
      or (tg_op='UPDATE' and (new.status is distinct from old.status
        or new.submitted_at is distinct from old.submitted_at
        or new.reviewed_at is distinct from old.reviewed_at
        or new.review_note is distinct from old.review_note)) then
      raise exception 'organization review fields require the authorized backend' using errcode='42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger protect_org_review before insert or update on public.organizations
for each row execute function public.protect_org_review();
revoke execute on function public.protect_org_review() from public,anon,authenticated;

-- PG rows are administrative drafts. Only the published Storage files are public.
drop policy language_resources_select_public on public.language_resources;
-- Unused legacy helper grants owner-like visibility based on a global role flag.
revoke execute on function public.owner_can_select_own_queue(uuid) from public,anon,authenticated;
alter function public.is_org_owner(uuid) set search_path=public,pg_temp;

-- Revoked operators must not retain monitor-identity reads through a stale row.
alter policy queue_monitors_select on public.queue_monitors using (
  public.is_queue_owner(queue_id) or public.is_admin() or public.is_queue_operator(queue_id)
  or email=(select p.email from public.profiles p where p.id=(select auth.uid()) limit 1)
);
notify pgrst, 'reload schema';
