import { FastifyInstance } from 'fastify';
import { sql } from '../db';
import { config } from '../config';
import { initPayment } from '../lib/ameria';
import { getOrgRole, getMyOrganization, isAdmin } from '../lib/orgs';

const EDITABLE = ['name', 'description', 'address', 'logo_svg'] as const;
const PROTECTED = [
  'id',
  'owner_id',
  'commission_rate',
  'flat_fee',
  'subscription_tier',
  'subscription_start',
  'subscription_end',
  'status',
  'submitted_at',
  'reviewed_at',
  'review_note',
  'created_at',
  'updated_at',
];

export async function orgRoutes(app: FastifyInstance) {
  app.post<{
    Body: {
      name?: string;
      description?: string | null;
      address?: string | null;
      logoSvg?: string | null;
    };
  }>('/api/orgs', { preHandler: app.requireAuth }, async (request, reply) => {
    const { name, description, address, logoSvg } = request.body ?? {};
    if (!name || !name.trim()) {
      return reply.code(400).send({ error: 'name is required' });
    }
    if (await getMyOrganization(request.userId)) {
      return reply.code(409).send({ error: 'org_exists' });
    }
    const rows = await sql`
      insert into organizations (owner_id, name, description, address, logo_svg)
      values (${request.userId}, ${name.trim()}, ${description ?? null}, ${address ?? null}, ${logoSvg ?? null})
      returning *`;
    await sql`update profiles set is_queue_owner = true where id = ${request.userId}`;
    return { org: rows[0] };
  });

  app.get('/api/orgs', { preHandler: app.requireAuth }, async (request) => {
    const rows = await sql`
      select * from organizations
      where owner_id = ${request.userId}
      order by created_at asc`;
    return { org: rows[0] ?? null, orgs: rows };
  });

  app.post<{ Params: { id: string } }>(
    '/api/orgs/:id/submit',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id } = request.params;
      if ((await getOrgRole(id, request.userId)) !== 'owner') {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const rows = await sql<{ status: string; name: string }[]>`
        select status, name from organizations where id = ${id}`;
      const org = rows[0];
      if (!org) return reply.code(404).send({ error: 'not_found' });
      if (!org.name?.trim()) {
        return reply.code(400).send({ error: 'org_name_required' });
      }
      if (org.status === 'confirmed') {
        return reply.code(409).send({ error: 'already_confirmed' });
      }
      if (org.status === 'pending') {
        return reply.code(409).send({ error: 'already_pending' });
      }
      const updated = await sql`
        update organizations
        set status = 'pending', submitted_at = now(), reviewed_at = null, review_note = null
        where id = ${id}
        returning *`;
      return { org: updated[0] };
    },
  );

  app.get<{ Querystring: { status?: string } }>(
    '/api/admin/orgs',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const status = request.query.status;
      const rows = status
        ? await sql`
            select o.*, u.email as owner_email
            from organizations o join auth.users u on u.id = o.owner_id
            where o.status = ${status}
            order by o.submitted_at asc nulls last, o.created_at asc`
        : await sql`
            select o.*, u.email as owner_email
            from organizations o join auth.users u on u.id = o.owner_id
            order by o.submitted_at asc nulls last, o.created_at asc`;
      return { orgs: rows };
    },
  );

  app.patch<{ Params: { id: string }; Body: { status?: string; note?: string } }>(
    '/api/admin/orgs/:id/status',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const { status, note } = request.body ?? {};
      if (status !== 'confirmed' && status !== 'rejected' && status !== 'pending' && status !== 'draft') {
        return reply.code(400).send({ error: 'invalid_status' });
      }
      const updated = await sql`
        update organizations
        set status = ${status}, reviewed_at = now(), review_note = ${note ?? null}
        where id = ${request.params.id}
        returning *`;
      if (!updated[0]) {
        return reply.code(404).send({ error: 'not_found' });
      }
      return { org: updated[0] };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/orgs/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const role = await getOrgRole(request.params.id, request.userId);
      if (!role) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const rows = await sql`select * from organizations where id = ${request.params.id}`;
      if (!rows[0]) {
        return reply.code(404).send({ error: 'not_found' });
      }
      return { org: rows[0] };
    },
  );

  app.patch<{ Params: { id: string }; Body: Record<string, unknown> }>(
    '/api/orgs/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const role = await getOrgRole(request.params.id, request.userId);
      if (role !== 'owner') {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const body = request.body ?? {};
      const attempted = Object.keys(body).filter((k) => PROTECTED.includes(k));
      if (attempted.length > 0) {
        return reply.code(403).send({ error: 'field_not_editable', fields: attempted });
      }
      const data: Record<string, unknown> = {};
      for (const k of EDITABLE) {
        if (body[k] !== undefined) data[k] = body[k];
      }
      if (Object.keys(data).length === 0) {
        return reply.code(400).send({ error: 'no_editable_fields' });
      }
      const rows = await sql`
        update organizations set ${sql(data)}
        where id = ${request.params.id}
        returning *`;
      return { org: rows[0] };
    },
  );

    app.delete<{ Params: { id: string } }>(
    '/api/orgs/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const role = await getOrgRole(request.params.id, request.userId);
      if (role !== 'owner') {
        return reply.code(403).send({ error: 'forbidden' });
      }
      // 1 account = 1 organization, so the organization cannot be deleted on its own.
      return reply.code(409).send({ error: 'org_not_deletable' });
    },
  );
}
