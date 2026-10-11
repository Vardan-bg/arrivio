import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { getOrgRole, isAdmin } from '../lib/orgs';
import { getStaffRole } from '../lib/tickets';

type TranslationBody = {
  name?: string;
  description?: string;
  address?: string;
  city?: string;
  state_region?: string;
  postcode?: string;
  country?: string;
  country_code?: string;
  latitude?: number | null;
  longitude?: number | null;
};

async function canEditOrg(orgId: string, userId: string): Promise<boolean> {
  return (await getOrgRole(orgId, userId)) === 'owner' || (await isAdmin(userId));
}

async function canEditQueue(queueId: string, userId: string): Promise<boolean> {
  return (await getStaffRole(queueId, userId)) === 'owner' || (await isAdmin(userId));
}

/**
 * Entity translations. The default-locale edit writes the canonical columns;
 * any other locale upserts a `*_translations` row. Coordinates are physical,
 * so they are written to the canonical row regardless of locale. Ownership is
 * enforced here (the backend bypasses RLS).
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
        {
          default_locale: string;
          name: string | null;
          description: string | null;
          address: string | null;
          city: string | null;
          state_region: string | null;
          postcode: string | null;
          country: string | null;
          country_code: string | null;
          latitude: number | null;
          longitude: number | null;
        }[]
      >`select default_locale, name, description, address, city, state_region, postcode, country,
               country_code, latitude, longitude
        from organizations where id = ${id}`;
      if (!org) return reply.code(404).send({ error: 'not_found' });
      const translations = await sql`
        select locale, name, description, address, city, state_region, postcode, country, country_code
        from organization_translations
        where organization_id = ${id} order by locale`;
      return {
        defaultLocale: org.default_locale,
        canonical: {
          name: org.name,
          description: org.description,
          address: org.address,
          city: org.city,
          state_region: org.state_region,
          postcode: org.postcode,
          country: org.country,
          country_code: org.country_code,
          latitude: org.latitude,
          longitude: org.longitude,
        },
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
            city = coalesce(${body.city ?? null}, city),
            state_region = coalesce(${body.state_region ?? null}, state_region),
            postcode = coalesce(${body.postcode ?? null}, postcode),
            country = coalesce(${body.country ?? null}, country),
            country_code = coalesce(${body.country_code ?? null}, country_code),
            updated_at = now()
          where id = ${id}`;
      } else {
        await sql`
          insert into organization_translations
            (organization_id, locale, name, description, address, city, state_region, postcode, country,
             country_code, updated_by, updated_at)
          values (${id}, ${locale}, ${body.name ?? null}, ${body.description ?? null},
                  ${body.address ?? null}, ${body.city ?? null}, ${body.state_region ?? null},
                  ${body.postcode ?? null}, ${body.country ?? null}, ${body.country_code ?? null},
                  ${request.userId}, now())
          on conflict (organization_id, locale) do update set
            name = excluded.name, description = excluded.description, address = excluded.address,
            city = excluded.city, state_region = excluded.state_region, postcode = excluded.postcode,
            country = excluded.country, country_code = excluded.country_code,
            updated_by = excluded.updated_by, updated_at = now()`;
      }
      if (body.latitude !== undefined || body.longitude !== undefined) {
        await sql`
          update organizations set
            latitude = coalesce(${body.latitude ?? null}, latitude),
            longitude = coalesce(${body.longitude ?? null}, longitude)
          where id = ${id}`;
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
        {
          default_locale: string;
          name: string | null;
          description: string | null;
          address: string | null;
          city: string | null;
          state_region: string | null;
          postcode: string | null;
          country: string | null;
          country_code: string | null;
          latitude: number | null;
          longitude: number | null;
        }[]
      >`select default_locale, name, description, address, city, state_region, postcode, country,
               country_code, latitude, longitude
        from queues where id = ${id}`;
      if (!queue) return reply.code(404).send({ error: 'not_found' });
      const translations = await sql`
        select locale, name, description, address, city, state_region, postcode, country, country_code
        from queue_translations
        where queue_id = ${id} order by locale`;
      return {
        defaultLocale: queue.default_locale,
        canonical: {
          name: queue.name,
          description: queue.description,
          address: queue.address,
          city: queue.city,
          state_region: queue.state_region,
          postcode: queue.postcode,
          country: queue.country,
          country_code: queue.country_code,
          latitude: queue.latitude,
          longitude: queue.longitude,
        },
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
            address = coalesce(${body.address ?? null}, address),
            city = coalesce(${body.city ?? null}, city),
            state_region = coalesce(${body.state_region ?? null}, state_region),
            postcode = coalesce(${body.postcode ?? null}, postcode),
            country = coalesce(${body.country ?? null}, country),
            country_code = coalesce(${body.country_code ?? null}, country_code),
            updated_at = now()
          where id = ${id}`;
      } else {
        await sql`
          insert into queue_translations
            (queue_id, locale, name, description, address, city, state_region, postcode, country,
             country_code, updated_by, updated_at)
          values (${id}, ${locale}, ${body.name ?? null}, ${body.description ?? null},
                  ${body.address ?? null}, ${body.city ?? null}, ${body.state_region ?? null},
                  ${body.postcode ?? null}, ${body.country ?? null}, ${body.country_code ?? null},
                  ${request.userId}, now())
          on conflict (queue_id, locale) do update set
            name = excluded.name, description = excluded.description, address = excluded.address,
            city = excluded.city, state_region = excluded.state_region, postcode = excluded.postcode,
            country = excluded.country, country_code = excluded.country_code,
            updated_by = excluded.updated_by, updated_at = now()`;
      }
      if (body.latitude !== undefined || body.longitude !== undefined) {
        await sql`
          update queues set
            latitude = coalesce(${body.latitude ?? null}, latitude),
            longitude = coalesce(${body.longitude ?? null}, longitude)
          where id = ${id}`;
      }
      return { ok: true };
    },
  );
}
