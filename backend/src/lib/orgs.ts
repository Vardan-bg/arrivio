import { sql } from '../db';

export type OrgRole = 'owner' | 'staff' | null;

export async function getMyOrganization(userId: string): Promise<{ id: string } | null> {
  const rows = await sql<{ id: string }[]>`
    select id from organizations where owner_id = ${userId} limit 1`;
  return rows[0] ?? null;
}

export async function isAdmin(userId: string): Promise<boolean> {
  const rows = await sql<{ is_admin: boolean }[]>`
    select is_admin from profiles where id = ${userId}`;
  return rows[0]?.is_admin === true;
}

/** Platform admin OR a dedicated reviewer may act on the review queue. */
export async function canReview(userId: string): Promise<boolean> {
  const rows = await sql<{ is_admin: boolean; is_reviewer: boolean }[]>`
    select is_admin, is_reviewer from profiles where id = ${userId}`;
  return rows[0]?.is_admin === true || rows[0]?.is_reviewer === true;
}

export async function getOrgRole(orgId: string, userId: string): Promise<OrgRole> {
  const rows = await sql<{ role: 'owner' | 'staff' }[]>`
    select case
             when o.owner_id = ${userId} then 'owner'
             else 'staff'
           end as role
    from organizations o
    where o.id = ${orgId}
      and (
        o.owner_id = ${userId}
        or exists (
          select 1
          from queues q
          join queue_operators qo on qo.queue_id = q.id
          where q.organization_id = o.id
            and qo.operator_id = ${userId}
            and qo.status = 'active'
        )
      )`;
  return rows[0]?.role ?? null;
}
