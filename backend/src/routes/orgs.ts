import { FastifyInstance } from 'fastify';
import { sql } from '../db';
import { getOrgRole } from '../lib/orgs';

const EDITABLE = ['name', 'description', 'address', 'logo_svg'] as const;
const PROTECTED = [
  'id',
  'owner_id',
  'commission_rate',
  'flat_fee',
  'subscription_tier',
  'subscription_start',
  'subscription_end',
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
      order by created_at desc`;
    return { orgs: rows };
  });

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

  app.post<{ Params: { id: string }; Body: { planId?: string } }>(
    '/api/orgs/:id/subscription',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id } = request.params;
      if ((await getOrgRole(id, request.userId)) !== 'owner') {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const planId = request.body?.planId;
      if (!planId) {
        return reply.code(400).send({ error: 'plan_required' });
      }
      const plans = await sql<{ id: string; commission_rate: number | null; flat_fee: number | null }[]>`
        select id, commission_rate, flat_fee from subscription_plans where id = ${planId}`;
      if (!plans[0]) {
        return reply.code(400).send({ error: 'invalid_plan' });
      }
      const now = new Date();
      const end = planId === 'free' ? null : new Date(now.getTime() + 30 * 86400000);
      const rows = await sql`
        update organizations
        set subscription_tier = ${planId},
            commission_rate = ${plans[0].commission_rate},
            flat_fee = ${plans[0].flat_fee},
            subscription_start = ${now.toISOString()},
            subscription_end = ${end ? end.toISOString() : null}
        where id = ${id}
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
      try {
        await sql`delete from organizations where id = ${request.params.id}`;
      } catch (e) {
        if ((e as { code?: string }).code === '23503') {
          return reply.code(409).send({ error: 'organization_has_dependencies' });
        }
        throw e;
      }
      return { success: true };
    },
  );
}
