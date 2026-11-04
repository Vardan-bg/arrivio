import type { FastifyInstance } from 'fastify';
import { sql } from '../db';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function queueLaunchRoutes(app: FastifyInstance) {
  app.get<{ Params: { id: string } }>(
    '/api/queues/:id/launch',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!uuid.test(request.params.id)) return reply.code(404).send({ error: 'not_found' });
      const [queue] =
        await sql`select * from queues_with_content where id=${request.params.id} and owner_id=${request.userId}`;
      if (!queue) return reply.code(403).send({ error: 'forbidden' });
      const [services, operators, occurrences, publication] = await Promise.all([
        sql`select qa.id, qa.name, qa.parent_id,
          (select count(distinct oa.operator_id)::int from operator_assignments oa
            join queue_operators qo on qo.operator_id=oa.operator_id and qo.queue_id=${queue.id}
            where oa.assignment_id=qa.id and qo.status='active') as operator_count
        from queue_assignments qa where qa.queue_id=${queue.id}
        or (qa.scope='org' and qa.organization_id=${queue.organization_id}) order by qa.sort_order, qa.id`,
        sql`select operator_id, status from queue_operators where queue_id=${queue.id}`,
        sql`select id, starts_at, ends_at, status, capacity, registration_open_at, registration_close_at
        from attendance_occurrences where queue_id=${queue.id} order by starts_at`,
        sql`select p.draft_revision, pub.revision as published_revision from attendance_pages p
        left join attendance_page_publications pub on pub.queue_id=p.queue_id where p.queue_id=${queue.id}`,
      ]);
      return {
        queue,
        services,
        operators,
        occurrences,
        publication: publication[0] ?? null,
        ownUserId: request.userId,
      };
    },
  );

  // One explicit operation; transaction and queue lock make retries safe.
  app.post<{ Params: { id: string }; Body: { name?: string } }>(
    '/api/queues/:id/setup-service',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const name = typeof request.body?.name === 'string' ? request.body.name.trim() : '';
      if (!name || name.length > 120) return reply.code(400).send({ error: 'invalid_name' });
      if (!uuid.test(request.params.id)) return reply.code(404).send({ error: 'not_found' });
      const result = await sql.begin(async (tx) => {
        const [queue] =
          await tx`select id, mode from queues where id=${request.params.id} and owner_id=${request.userId} for update`;
        if (!queue) return null;
        if (queue.mode === 'attendance') return { wrongMode: true };
        const [existing] =
          await tx`select id from queue_assignments where queue_id=${queue.id} and name=${name} and parent_id is null order by id limit 1`;
        if (existing) {
          const [child] =
            await tx`select id from queue_assignments where parent_id=${existing.id} limit 1`;
          if (child) return { hierarchy: true };
        }
        const [service] = existing
          ? [existing]
          : await tx`insert into queue_assignments(queue_id, name, scope) values (${queue.id}, ${name}, 'queue') returning id`;
        await tx`insert into queue_operators(queue_id,operator_id,invited_by,status) values (${queue.id},${request.userId},${request.userId},'active')
        on conflict(queue_id,operator_id) do update set status='active'`;
        await tx`update profiles set is_operator=true where id=${request.userId}`;
        await tx`insert into operator_assignments(queue_id,operator_id,assignment_id) values (${queue.id},${request.userId},${service.id}) on conflict do nothing`;
        return { serviceId: service.id };
      });
      if (!result) return reply.code(403).send({ error: 'forbidden' });
      if ('wrongMode' in result) return reply.code(400).send({ error: 'wrong_mode' });
      if ('hierarchy' in result) return reply.code(409).send({ error: 'service_has_children' });
      return result;
    },
  );
}
