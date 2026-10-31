import { FastifyInstance } from 'fastify';
import { sql } from '../db';
import { emailConfigured, operatorInvitationEmail, sendMail } from '../lib/email';
import { webUrl } from '../lib/urls';
import { getStaffRole } from '../lib/tickets';
import { getOrgRole } from '../lib/orgs';
import { consumeRateLimit, sendRateLimited } from '../lib/rate-limit';

async function staffOnQueue(queueId: string, userId: string): Promise<boolean> {
  return (await getStaffRole(queueId, userId)) !== null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validate every referenced service before deleting or inserting any links. */
async function assignmentsInScope(
  ids: unknown,
  queueId?: string | null,
  orgId?: string | null,
): Promise<boolean> {
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !UUID.test(id)))
    return false;
  if (new Set(ids).size !== ids.length) return false;
  if (!ids.length) return true;
  const rows = await sql`
    select id from queue_assignments where id = any(${ids})
      and ((scope='queue' and queue_id=${queueId ?? null})
        or (scope='org' and organization_id=${orgId ?? null}))`;
  return rows.length === ids.length;
}

async function parentInScope(
  parentId: unknown,
  queueId?: string | null,
  orgId?: string | null,
): Promise<boolean> {
  if (parentId === null || parentId === undefined) return true;
  if (typeof parentId !== 'string' || !UUID.test(parentId)) return false;
  return assignmentsInScope([parentId], queueId, orgId);
}

export async function operatorRoutes(app: FastifyInstance) {
  app.get<{ Params: { queueId: string }; Querystring: { orgId?: string } }>(
    '/api/queues/:queueId/operators',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { queueId } = request.params;
      if (!(await staffOnQueue(queueId, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const orgId = request.query.orgId || null;
      const [queue] = await sql`select organization_id from queues where id=${queueId}`;
      if (orgId && queue?.organization_id !== orgId) {
        return reply.code(400).send({ error: 'queue_org_mismatch' });
      }
      const ops = await sql`
        select qo.*, p.first_name, p.last_name, p.email
        from queue_operators qo
        join profiles p on p.id = qo.operator_id
        where qo.queue_id = ${queueId}
        order by qo.created_at`;
      if (ops.length === 0) {
        return { operators: [] };
      }
      const operatorIds = ops.map((o) => o.operator_id);
      const queueRels = await sql`
        select operator_id, assignment_id from operator_assignments
        where queue_id = ${queueId} and operator_id = any(${operatorIds})`;
      let allRels = [...queueRels];
      if (orgId) {
        const globalIds = await sql`
          select id from queue_assignments
          where organization_id = ${orgId} and scope = 'org'`;
        if (globalIds.length > 0) {
          const gids = globalIds.map((g) => g.id);
          const globalRels = await sql`
            select operator_id, assignment_id from operator_assignments
            where operator_id = any(${operatorIds}) and assignment_id = any(${gids})`;
          allRels = [...allRels, ...globalRels];
        }
      }
      const assignmentIds = [...new Set(allRels.map((r) => r.assignment_id))];
      const names =
        assignmentIds.length > 0
          ? await sql`select id, name from queue_assignments where id = any(${assignmentIds})`
          : [];
      const nameMap = new Map(names.map((n) => [n.id, n.name]));
      const byOp = new Map<string, { id: string; name: string }[]>();
      for (const r of allRels) {
        const arr = byOp.get(r.operator_id) ?? [];
        arr.push({ id: r.assignment_id, name: nameMap.get(r.assignment_id) ?? '' });
        byOp.set(r.operator_id, arr);
      }
      return { operators: ops.map((o) => ({ ...o, assignments: byOp.get(o.operator_id) ?? [] })) };
    },
  );

  app.get('/api/operators/me/queues', { preHandler: app.requireAuth }, async (request) => {
    const rows = await sql`
        select q.*
        from queue_operators qo
        join queues_with_content q on q.id = qo.queue_id
        where qo.operator_id = ${request.userId}
          and qo.status = 'active'
          and q.status = 'active'
        order by q.created_at desc`;
    // View rows carry the source text, all translation rows (JSON) and the
    // organization name; the client resolves them for the active locale.
    return { queues: rows };
  });

  app.get<{ Querystring: { queueId?: string; orgId?: string } }>(
    '/api/operators/me/assignments',
    { preHandler: app.requireAuth },
    async (request) => {
      const { queueId, orgId } = request.query;
      const ids = new Set<string>();
      if (queueId) {
        const r = await sql`
          select assignment_id from operator_assignments
          where operator_id = ${request.userId} and queue_id = ${queueId}`;
        for (const row of r) ids.add(row.assignment_id);
      }
      if (orgId) {
        const gids = await sql`
          select id from queue_assignments where organization_id = ${orgId} and scope = 'org'`;
        if (gids.length > 0) {
          const arr = gids.map((g) => g.id);
          const r = await sql`
            select assignment_id from operator_assignments
            where operator_id = ${request.userId} and assignment_id = any(${arr})`;
          for (const row of r) ids.add(row.assignment_id);
        }
      }
      // A removed category stops new work, but the participant must still see
      // their ongoing ticket and be able to finish it (including after reload).
      const serving = queueId
        ? await sql`
        select ticket_id from operations_service_sessions where queue_id=${queueId}
        and operator_id=${request.userId} and ended_at is null`
        : [];
      return { assignmentIds: [...ids], servingTicketIds: serving.map((s) => s.ticket_id) };
    },
  );

  app.post<{
    Params: { queueId: string };
    Body: { email?: string; assignmentIds?: string[] };
  }>(
    '/api/queues/:queueId/operators/invite',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { queueId } = request.params;
      if (!(await staffOnQueue(queueId, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const email = request.body?.email?.trim().toLowerCase();
      const assignmentIds = request.body?.assignmentIds ?? [];
      if (!email || !email.includes('@')) {
        return reply.code(400).send({ error: 'email is required' });
      }
      const [queue] = await sql`select organization_id from queues where id=${queueId}`;
      if (!(await assignmentsInScope(assignmentIds, queueId, queue?.organization_id))) {
        return reply.code(400).send({ error: 'assignment_scope_mismatch' });
      }
      const existing = await sql`
        select id from operator_invitations
        where queue_id = ${queueId} and lower(email) = ${email} and status = 'pending'`;
      if (existing[0]) {
        return reply.code(409).send({ error: 'already_invited' });
      }
      const metadata = assignmentIds.length > 0 ? { assignment_ids: assignmentIds } : {};
      const rows = await sql`
        insert into operator_invitations (queue_id, email, invited_by, metadata)
        values (${queueId}, ${email}, ${request.userId}, ${JSON.stringify(metadata)}::jsonb)
        returning *`;
      // Best-effort invite email; the invitation row is the source of truth.
      if (emailConfigured()) {
        const [queueInfo] = await sql<
          {
            name: string;
            organization_name: string | null;
            default_locale: string | null;
            first_name: string | null;
            last_name: string | null;
          }[]
        >`
          select qw.name, qw.organization_name, qw.default_locale, p.first_name, p.last_name
          from queues_with_content qw
          left join profiles p on p.id = ${request.userId}
          where qw.id = ${queueId}`;
        const invitedByName =
          queueInfo?.first_name && queueInfo?.last_name
            ? `${queueInfo.first_name} ${queueInfo.last_name}`
            : null;
        // The invitee may already have an account (with a stored locale);
        // otherwise the invite goes out in English.
        const [invitee] = await sql<{ locale: string | null }[]>`
          select locale from profiles where lower(email) = ${email}`;
        void sendMail(
          operatorInvitationEmail({
            to: email,
            locale: invitee?.locale,
            queueName: queueInfo?.name ?? '',
            organizationName: queueInfo?.organization_name ?? null,
            invitedByName,
            inviteUrl: webUrl(queueInfo?.default_locale, '/invitations'),
          }),
        );
      }
      return { invitation: rows[0] };
    },
  );

  app.get<{ Params: { queueId: string } }>(
    '/api/queues/:queueId/invitations/pending',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { queueId } = request.params;
      if (!(await staffOnQueue(queueId, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const rows = await sql`
        select id, queue_id, email, token, metadata, created_at
        from operator_invitations
        where queue_id = ${queueId} and status = 'pending'
        order by created_at`;
      return { invitations: rows };
    },
  );

  app.put<{
    Params: { operatorId: string };
    Body: { assignmentIds?: string[]; queueId?: string; orgId?: string };
  }>(
    '/api/operators/:operatorId/assignments',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { operatorId } = request.params;
      const { assignmentIds = [], queueId, orgId } = request.body ?? {};
      if (queueId && orgId) {
        const [queue] = await sql`select organization_id from queues where id=${queueId}`;
        if (queue?.organization_id !== orgId) {
          return reply.code(400).send({ error: 'queue_org_mismatch' });
        }
      }
      if (orgId) {
        if (!(await getOrgRole(orgId, request.userId))) {
          return reply.code(403).send({ error: 'forbidden' });
        }
      }
      if (queueId) {
        if (!(await staffOnQueue(queueId, request.userId))) {
          return reply.code(403).send({ error: 'forbidden' });
        }
      } else if (!orgId) {
        return reply.code(400).send({ error: 'queueId or orgId is required' });
      }
      if (!(await assignmentsInScope(assignmentIds, queueId, orgId))) {
        return reply.code(400).send({ error: 'assignment_scope_mismatch' });
      }
      // Registered users keep their operators: while the queue (or any queue of
      // the org, for a global assignment) has active tickets, assignments can
      // be added but not removed.
      if (queueId) {
        const active = await sql<{ c: number }[]>`
          select count(*)::int as c from tickets
          where queue_id = ${queueId} and status in ('waiting', 'called', 'in_progress')`;
        if ((active[0]?.c ?? 0) > 0) {
          const current = await sql<{ assignment_id: string }[]>`
            select assignment_id from operator_assignments
            where operator_id = ${operatorId} and queue_id = ${queueId}`;
          if (current.some((r) => !assignmentIds.includes(r.assignment_id))) {
            return reply.code(409).send({ error: 'queue_has_active_tickets' });
          }
        }
      } else if (orgId) {
        const active = await sql<{ c: number }[]>`
          select count(*)::int as c
          from tickets t join queues q on q.id = t.queue_id
          where q.organization_id = ${orgId} and t.status in ('waiting', 'called', 'in_progress')`;
        if ((active[0]?.c ?? 0) > 0) {
          const current = await sql<{ assignment_id: string }[]>`
            select assignment_id from operator_assignments
            where operator_id = ${operatorId}
              and assignment_id in (
                select id from queue_assignments
                where organization_id = ${orgId} and scope = 'org'
              )`;
          if (current.some((r) => !assignmentIds.includes(r.assignment_id))) {
            return reply.code(409).send({ error: 'queue_has_active_tickets' });
          }
        }
      }
      await sql.begin(async (tx) => {
        let globalIds: string[] = [];
        if (orgId) {
          const g = await tx`
            select id from queue_assignments
            where organization_id = ${orgId} and scope = 'org'`;
          globalIds = g.map((x) => x.id);
        }
        if (queueId) {
          await tx`
            delete from operator_assignments
            where operator_id = ${operatorId} and queue_id = ${queueId}`;
        }
        if (globalIds.length > 0) {
          await tx`
            delete from operator_assignments
            where operator_id = ${operatorId} and assignment_id = any(${globalIds})`;
        }
        if (assignmentIds.length === 0) return;
        const assignments = await tx`
          select id, scope, queue_id from queue_assignments where id = any(${assignmentIds})`;
        const rows = assignments.map((a) => ({
          operator_id: operatorId,
          assignment_id: a.id,
          queue_id: a.scope === 'queue' ? a.queue_id : null,
        }));
        await tx`insert into operator_assignments ${tx(rows, 'operator_id', 'assignment_id', 'queue_id')}`;
      });
      return { success: true };
    },
  );

  app.patch<{ Params: { id: string }; Body: { status?: string } }>(
    '/api/queue-operators/:id/status',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const status = request.body?.status?.trim();
      if (!status) {
        return reply.code(400).send({ error: 'status is required' });
      }
      const rows = await sql`select queue_id from queue_operators where id = ${request.params.id}`;
      const row = rows[0];
      if (!row) {
        return reply.code(404).send({ error: 'not_found' });
      }
      if (!(await staffOnQueue(row.queue_id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const updated = await sql`
        update queue_operators set status = ${status}
        where id = ${request.params.id} returning *`;
      return { operator: updated[0] };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/queue-operators/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const rows = await sql`select queue_id from queue_operators where id = ${request.params.id}`;
      const row = rows[0];
      if (!row) {
        return reply.code(404).send({ error: 'not_found' });
      }
      if (!(await staffOnQueue(row.queue_id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      // Do not strand registered users by removing their operator.
      const active = await sql<{ c: number }[]>`
        select count(*)::int as c from tickets
        where queue_id = ${row.queue_id} and status in ('waiting', 'called', 'in_progress')`;
      if ((active[0]?.c ?? 0) > 0) {
        return reply.code(409).send({ error: 'queue_has_active_tickets' });
      }
      await sql`delete from queue_operators where id = ${request.params.id}`;
      return { success: true };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/invitations/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const rows =
        await sql`select queue_id from operator_invitations where id = ${request.params.id}`;
      const row = rows[0];
      if (!row) {
        return reply.code(404).send({ error: 'not_found' });
      }
      if (!(await staffOnQueue(row.queue_id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      await sql`delete from operator_invitations where id = ${request.params.id}`;
      return { success: true };
    },
  );

  app.put<{ Params: { id: string }; Body: { assignmentIds?: string[] } }>(
    '/api/invitations/:id/assignments',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const rows =
        await sql`select queue_id from operator_invitations where id = ${request.params.id}`;
      const row = rows[0];
      if (!row) {
        return reply.code(404).send({ error: 'not_found' });
      }
      if (!(await staffOnQueue(row.queue_id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const assignmentIds = request.body?.assignmentIds ?? [];
      const [queue] = await sql`select organization_id from queues where id=${row.queue_id}`;
      if (!(await assignmentsInScope(assignmentIds, row.queue_id, queue?.organization_id))) {
        return reply.code(400).send({ error: 'assignment_scope_mismatch' });
      }
      const metadata = assignmentIds.length > 0 ? { assignment_ids: assignmentIds } : {};
      await sql`update operator_invitations set metadata = ${JSON.stringify(metadata)}::jsonb where id = ${request.params.id}`;
      return { success: true };
    },
  );

  app.get('/api/invitations/mine', { preHandler: app.requireAuth }, async (request) => {
    const me = await sql`select email from profiles where id = ${request.userId}`;
    const email = me[0]?.email;
    if (!email) {
      return { invitations: [] };
    }
    const rows = await sql`
      select oi.id, oi.queue_id, oi.token, oi.created_at, q.name as queue_name,
             o.name as org_name, p.first_name, p.last_name
      from operator_invitations oi
      join queues_with_content q on q.id = oi.queue_id
      join organizations_with_content o on o.id = q.organization_id
      left join profiles p on p.id = oi.invited_by
      where oi.email = ${email} and oi.status = 'pending' and oi.expires_at > now()
      order by oi.created_at desc`;
    return {
      invitations: rows.map((r) => ({
        id: r.id,
        queue_id: r.queue_id,
        queue_name: r.queue_name,
        org_name: r.org_name,
        invited_by_name: r.first_name && r.last_name ? `${r.first_name} ${r.last_name}` : null,
        token: r.token,
        created_at: r.created_at,
      })),
    };
  });

  app.get<{ Querystring: { email?: string; queueId?: string } }>(
    '/api/invitations/check',
    { preHandler: app.optionalAuth },
    async (request) => {
      const email = request.query.email?.trim().toLowerCase();
      const queueId = request.query.queueId;
      if (!email || !queueId) {
        return { invited: false };
      }
      const r = await sql`
        select 1 from operator_invitations
        where queue_id = ${queueId} and lower(email) = ${email}
          and status = 'pending' and expires_at > now()`;
      return { invited: !!r[0] };
    },
  );

  app.post<{ Body: { token?: string } }>(
    '/api/invitations/redeem',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const ipLimit = consumeRateLimit(`invite-redeem:ip:${request.ip}`, 60, 60 * 60_000);
      if (!ipLimit.ok) return sendRateLimited(reply, ipLimit.retryAfter);
      const userLimit = consumeRateLimit(`invite-redeem:user:${request.userId}`, 20, 60 * 60_000);
      if (!userLimit.ok) return sendRateLimited(reply, userLimit.retryAfter);
      const token = request.body?.token?.trim();
      if (!token) {
        return reply.code(400).send({ error: 'token is required' });
      }
      const result = await sql.begin(async (tx) => {
        // Lock before checking status: concurrent redemption cannot both succeed.
        const [inv] = await tx`
          select id, queue_id, email, invited_by from operator_invitations
          where token::text=${token} and status='pending' and expires_at>now()
          for update`;
        if (!inv) return { status: 400, error: 'invitation not found, already used, or expired' };
        // Use the account identity, not a client-editable contact field.
        const [user] = await tx`select email from auth.users where id=${request.userId}`;
        if (!user?.email || user.email.trim().toLowerCase() !== inv.email.trim().toLowerCase()) {
          return { status: 403, error: 'invitation belongs to another account' };
        }
        await tx`
          update operator_invitations set status = 'accepted', used_by = ${request.userId}, used_at = now()
          where id = ${inv.id}`;
        await tx`
          insert into queue_operators (queue_id, operator_id, invited_by, status)
          values (${inv.queue_id}, ${request.userId}, ${inv.invited_by}, 'active')
          on conflict (queue_id, operator_id) do update set status = 'active'`;
        await tx`update profiles set is_operator = true where id = ${request.userId}`;
        return { status: 200, queueId: inv.queue_id };
      });
      if (result.error) return reply.code(result.status).send({ error: result.error });
      return { ok: true, queueId: result.queueId };
    },
  );

  /**
   * Public reads: the assignment tree is the SERVICE LIST a customer must see
   * to book (name, hierarchy, order). It carries no personal data, so it is not
   * staff-gated — the booking screen runs for ordinary customers and would
   * otherwise 403. Mutations below remain staff-only.
   */
  app.get<{ Params: { queueId: string } }>(
    '/api/queues/:queueId/assignments',
    { preHandler: app.optionalAuth },
    async (request) => {
      const rows = await sql`
        select * from queue_assignments
        where queue_id = ${request.params.queueId} and scope = 'queue'
        order by sort_order`;
      return { assignments: rows };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/orgs/:id/assignments',
    { preHandler: app.optionalAuth },
    async (request) => {
      const rows = await sql`
        select * from queue_assignments
        where organization_id = ${request.params.id} and scope = 'org'
        order by sort_order`;
      return { assignments: rows };
    },
  );

  app.get<{ Querystring: { queueId?: string; orgId?: string } }>(
    '/api/assignments',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { queueId, orgId } = request.query;
      if (queueId && !(await staffOnQueue(queueId, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      if (orgId && !(await getOrgRole(orgId, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const [global, local] = await Promise.all([
        orgId
          ? sql`select * from queue_assignments where organization_id = ${orgId} and scope = 'org' order by sort_order`
          : Promise.resolve([]),
        queueId
          ? sql`select * from queue_assignments where queue_id = ${queueId} and scope = 'queue' order by sort_order`
          : Promise.resolve([]),
      ]);
      return { global, local };
    },
  );

  app.post<{
    Body: {
      name?: string;
      queueId?: string;
      orgId?: string;
      parentId?: string | null;
      description?: string | null;
      sortOrder?: number;
    };
  }>('/api/assignments', { preHandler: app.requireAuth }, async (request, reply) => {
    const { name, queueId, orgId, parentId, description, sortOrder } = request.body ?? {};
    if (!name || !name.trim()) {
      return reply.code(400).send({ error: 'name is required' });
    }
    if (!(await parentInScope(parentId, orgId ? null : queueId, orgId))) {
      return reply.code(400).send({ error: 'parent_scope_mismatch' });
    }
    if (orgId) {
      if (!(await getOrgRole(orgId, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const rows = await sql`
        insert into queue_assignments (organization_id, name, parent_id, description, sort_order, scope)
        values (${orgId}, ${name.trim()}, ${parentId ?? null}, ${description ?? null}, ${sortOrder ?? 0}, 'org')
        returning *`;
      return { assignment: rows[0] };
    }
    if (!queueId) {
      return reply.code(400).send({ error: 'queueId or orgId is required' });
    }
    if (!(await staffOnQueue(queueId, request.userId))) {
      return reply.code(403).send({ error: 'forbidden' });
    }
    const rows = await sql`
      insert into queue_assignments (queue_id, name, parent_id, description, sort_order, scope)
      values (${queueId}, ${name.trim()}, ${parentId ?? null}, ${description ?? null}, ${sortOrder ?? 0}, 'queue')
      returning *`;
    return { assignment: rows[0] };
  });

  app.patch<{ Params: { id: string }; Body: Record<string, unknown> }>(
    '/api/assignments/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const rows = await sql`
        select id, scope, queue_id, organization_id from queue_assignments where id = ${request.params.id}`;
      const row = rows[0];
      if (!row) {
        return reply.code(404).send({ error: 'not_found' });
      }
      if (row.scope === 'queue') {
        if (!(await staffOnQueue(row.queue_id, request.userId))) {
          return reply.code(403).send({ error: 'forbidden' });
        }
      } else if (!(await getOrgRole(row.organization_id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const body = request.body ?? {};
      if (!(await parentInScope(body.parent_id, row.queue_id, row.organization_id))) {
        return reply.code(400).send({ error: 'parent_scope_mismatch' });
      }
      const data: Record<string, unknown> = {};
      for (const k of ['name', 'description', 'sort_order', 'parent_id']) {
        if (body[k] !== undefined) data[k] = body[k];
      }
      if (Object.keys(data).length === 0) {
        return reply.code(400).send({ error: 'no_editable_fields' });
      }
      const updated = await sql`
        update queue_assignments set ${sql(data)}
        where id = ${request.params.id} returning *`;
      return { assignment: updated[0] };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/assignments/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const rows = await sql`
        select id, scope, queue_id, organization_id from queue_assignments where id = ${request.params.id}`;
      const row = rows[0];
      if (!row) {
        return reply.code(404).send({ error: 'not_found' });
      }
      if (row.scope === 'queue') {
        if (!(await staffOnQueue(row.queue_id, request.userId))) {
          return reply.code(403).send({ error: 'forbidden' });
        }
      } else if (!(await getOrgRole(row.organization_id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      // A service with registered users cannot be deleted out from under them.
      if (row.scope === 'queue' && row.queue_id) {
        const active = await sql<{ c: number }[]>`
          select count(*)::int as c from tickets
          where queue_id = ${row.queue_id} and status in ('waiting', 'called', 'in_progress')`;
        if ((active[0]?.c ?? 0) > 0) {
          return reply.code(409).send({ error: 'queue_has_active_tickets' });
        }
      } else if (row.scope === 'org' && row.organization_id) {
        const active = await sql<{ c: number }[]>`
          select count(*)::int as c
          from tickets t join queues q on q.id = t.queue_id
          where q.organization_id = ${row.organization_id}
            and t.status in ('waiting', 'called', 'in_progress')`;
        if ((active[0]?.c ?? 0) > 0) {
          return reply.code(409).send({ error: 'queue_has_active_tickets' });
        }
      }
      try {
        await sql`delete from queue_assignments where id = ${request.params.id}`;
      } catch (e) {
        if ((e as { code?: string }).code === '23503') {
          return reply.code(409).send({ error: 'assignment_in_use' });
        }
        throw e;
      }
      return { success: true };
    },
  );
}
