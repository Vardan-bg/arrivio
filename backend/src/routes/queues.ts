import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { getOrgRole, isAdmin } from '../lib/orgs';
import { TRANSLATION_FIELDS } from '../lib/translations';

/** Language-independent queue fields accepted at creation. */
const QUEUE_FIELDS = [
  'organization_id',
  'visibility',
  'mode',
  'status',
  'category',
  'capacity',
  'verification_method',
  'working_hours',
  'monitor_theme',
  'monitor_sound',
  'slot_duration',
  'is_paid',
  'ticket_price',
  'currency',
  'timezone',
  'calendar_horizon',
  'cover_image_url',
  'latitude',
  'longitude',
  'default_locale',
] as const;

/**
 * Queue creation. Text is stored as the source-locale `queue_translations`
 * row, so the queue and its content land in one transaction (the create wizard
 * would otherwise leave a nameless queue behind if the second write failed).
 * Authz mirrors the RLS insert policy: the caller must be a queue owner, and
 * attaching to an organization requires being that organization's owner.
 */
export async function queueRoutes(app: FastifyInstance) {
  app.post<{ Body: Record<string, unknown> }>(
    '/api/queues',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const body = request.body ?? {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) return reply.code(400).send({ error: 'name_required' });
      if (typeof body.mode !== 'string' || !body.mode) {
        return reply.code(400).send({ error: 'mode_required' });
      }
      if (!(await isAdmin(request.userId))) {
        const [profile] = await sql<{ is_queue_owner: boolean }[]>`
          select is_queue_owner from profiles where id = ${request.userId}`;
        if (!profile?.is_queue_owner) return reply.code(403).send({ error: 'forbidden' });
      }
      const organizationId =
        typeof body.organization_id === 'string' ? body.organization_id : null;
      if (organizationId && (await getOrgRole(organizationId, request.userId)) !== 'owner') {
        return reply.code(403).send({ error: 'forbidden' });
      }
      let defaultLocale = 'en';
      if (body.default_locale !== undefined) {
        const locale = typeof body.default_locale === 'string' ? body.default_locale.trim() : '';
        const [known] = await sql<{ code: string }[]>`
          select code from languages where code = ${locale}`;
        if (!known) return reply.code(400).send({ error: 'unknown_locale' });
        defaultLocale = locale;
      }
      const data: Record<string, unknown> = {
        owner_id: request.userId,
        organization_id: organizationId,
        default_locale: defaultLocale,
      };
      for (const field of QUEUE_FIELDS) {
        if (field !== 'organization_id' && field !== 'default_locale' && body[field] !== undefined) {
          data[field] = body[field];
        }
      }
      const content: Record<string, string> = {};
      for (const field of TRANSLATION_FIELDS) {
        const value = body[field];
        if (typeof value === 'string') content[field] = value;
      }
      content.name = name;
      const queue = await sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          insert into queues ${tx(data)}
          returning id`;
        await tx`
          insert into queue_translations
            (queue_id, locale, name, description, address, city, state_region, postcode,
             country, country_code, updated_by)
          values (${row.id}, ${defaultLocale}, ${content.name}, ${content.description ?? null},
                  ${content.address ?? null}, ${content.city ?? null}, ${content.state_region ?? null},
                  ${content.postcode ?? null}, ${content.country ?? null},
                  ${content.country_code ?? null}, ${request.userId})`;
        const [created] = await tx`
          select * from queues_with_content where id = ${row.id}`;
        return created;
      });
      return { queue };
    },
  );
}
