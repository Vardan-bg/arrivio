import { sql } from '../db';

export type OrgRole = 'owner' | 'staff' | null;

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
