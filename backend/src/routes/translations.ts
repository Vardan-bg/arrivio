import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { getOrgRole, isAdmin } from '../lib/orgs';
import { getStaffRole } from '../lib/tickets';

type TranslationBody = { name?: string; description?: string; address?: string };

async function canEditOrg(orgId: string, userId: string): Promise<boolean> {
  return (await getOrgRole(orgId, userId)) === 'owner' || (await isAdmin(userId));
}

async function canEditQueue(queueId: string, userId: string): Promise<boolean> {
  return (await getStaffRole(queueId, userId)) === 'owner' || (await isAdmin(userId));
}

/**
 * Entity translations. The default-locale edit writes the canonical columns;
 * any other locale upserts a `*_translations` row. Ownership enforced here
 * (the backend bypasses RLS).
 */
export async function translationRoutes(app: FastifyInstance) {
  // ---- organizations ----
  app.get<{ Params: { id: string } }>(
    '/api/orgs/:id/translations',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id } = request.params;
      if (!(await canEditOrg(id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const [org] = await sql<
        { default_locale: string; name: string | null; description: string | null; address: string | null }[]
      >`select default_locale, name, description, address from organizations where id = ${id}`;
      if (!org) return reply.code(404).send({ error: 'not_found' });
      const translations = await sql`
        select locale, name, description, address from organization_translations
        where organization_id = ${id} order by locale`;
      return {
        defaultLocale: org.default_locale,
        canonical: { name: org.name, description: org.description, address: org.address },
        translations,
      };
    },
  );

  app.put<{ Params: { id: string; locale: string }; Body: TranslationBody }>(
    '/api/orgs/:id/translations/:locale',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id, locale } = request.params;
      if (!(await canEditOrg(id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const body = request.body ?? {};
      const [org] = await sql<{ default_locale: string }[]>`
        select default_locale from organizations where id = ${id}`;
      if (!org) return reply.code(404).send({ error: 'not_found' });

      if (locale === org.default_locale) {
        await sql`
          update organizations set
            name = coalesce(${body.name ?? null}, name),
            description = coalesce(${body.description ?? null}, description),
            address = coalesce(${body.address ?? null}, address),
            updated_at = now()
          where id = ${id}`;
      } else {
        await sql`
          insert into organization_translations
            (organization_id, locale, name, description, address, updated_by, updated_at)
          values (${id}, ${locale}, ${body.name ?? null}, ${body.description ?? null},
                  ${body.address ?? null}, ${request.userId}, now())
          on conflict (organization_id, locale) do update set
            name = excluded.name, description = excluded.description, address = excluded.address,
            updated_by = excluded.updated_by, updated_at = now()`;
      }
      return { ok: true };
    },
  );

  // ---- queues ----
  app.get<{ Params: { id: string } }>(
    '/api/queues/:id/translations',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id } = request.params;
      if (!(await canEditQueue(id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const [queue] = await sql<
        { default_locale: string; name: string | null; description: string | null }[]
      >`select default_locale, name, description from queues where id = ${id}`;
      if (!queue) return reply.code(404).send({ error: 'not_found' });
      const translations = await sql`
        select locale, name, description from queue_translations
        where queue_id = ${id} order by locale`;
      return {
        defaultLocale: queue.default_locale,
        canonical: { name: queue.name, description: queue.description },
        translations,
      };
    },
  );

  app.put<{ Params: { id: string; locale: string }; Body: TranslationBody }>(
    '/api/queues/:id/translations/:locale',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id, locale } = request.params;
      if (!(await canEditQueue(id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const body = request.body ?? {};
      const [queue] = await sql<{ default_locale: string }[]>`
        select default_locale from queues where id = ${id}`;
      if (!queue) return reply.code(404).send({ error: 'not_found' });

      if (locale === queue.default_locale) {
        await sql`
          update queues set
            name = coalesce(${body.name ?? null}, name),
            description = coalesce(${body.description ?? null}, description),
            updated_at = now()
          where id = ${id}`;
      } else {
        await sql`
          insert into queue_translations (queue_id, locale, name, description, updated_by, updated_at)
          values (${id}, ${locale}, ${body.name ?? null}, ${body.description ?? null},
                  ${request.userId}, now())
          on conflict (queue_id, locale) do update set
            name = excluded.name, description = excluded.description,
            updated_by = excluded.updated_by, updated_at = now()`;
      }
      return { ok: true };
    },
  );
}
