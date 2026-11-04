import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import {
  insertOccurrences,
  prepareOccurrences,
  type OccurrenceScheduleInput,
} from '../lib/attendance';
import { getOrgRole, isAdmin } from '../lib/orgs';
import { getStaffRole } from '../lib/tickets';
import { TRANSLATION_FIELDS } from '../lib/translations';
import { cloneAttendancePage, type AttendancePageDocument } from '../shared/attendance-page';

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
  'monitor_auto_print',
  'monitor_qr_scanner',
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
      if (body.monitor_auto_print !== undefined && typeof body.monitor_auto_print !== 'boolean')
        return reply.code(400).send({ error: 'invalid_monitor_auto_print' });
      if (body.monitor_qr_scanner !== undefined && typeof body.monitor_qr_scanner !== 'boolean')
        return reply.code(400).send({ error: 'invalid_monitor_qr_scanner' });
      if (body.add_self_as_operator !== undefined && typeof body.add_self_as_operator !== 'boolean')
        return reply.code(400).send({ error: 'invalid_add_self_as_operator' });
      if (!(await isAdmin(request.userId))) {
        const [profile] = await sql<{ is_queue_owner: boolean }[]>`
          select is_queue_owner from profiles where id = ${request.userId}`;
        if (!profile?.is_queue_owner) return reply.code(403).send({ error: 'forbidden' });
      }
      const organizationId = typeof body.organization_id === 'string' ? body.organization_id : null;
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
        if (
          field !== 'organization_id' &&
          field !== 'default_locale' &&
          body[field] !== undefined
        ) {
          data[field] = body[field];
        }
      }
      const content: Record<string, string> = {};
      for (const field of TRANSLATION_FIELDS) {
        const value = body[field];
        if (typeof value === 'string') content[field] = value;
      }
      content.name = name;
      // Attendance queues can be created with their whole date schedule in the
      // same transaction, so a failed date never leaves a queue behind and the
      // wizard does not need a second call.
      let schedule: OccurrenceScheduleInput[] = [];
      if (body.occurrences !== undefined) {
        if (!Array.isArray(body.occurrences)) {
          return reply.code(400).send({ error: 'invalid_occurrences' });
        }
        if (body.mode !== 'attendance') {
          return reply.code(400).send({ error: 'occurrences_require_attendance' });
        }
        schedule = body.occurrences as OccurrenceScheduleInput[];
      }
      const prepared = prepareOccurrences(schedule);
      if (!prepared.ok) return reply.code(400).send({ error: prepared.error });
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
        if (body.add_self_as_operator === true) {
          await tx`update profiles set is_operator = true where id = ${request.userId}`;
          await tx`insert into queue_operators (queue_id, operator_id, invited_by, status)
            values (${row.id}, ${request.userId}, ${request.userId}, 'active')
            on conflict (queue_id, operator_id) do nothing`;
        }
        await insertOccurrences(tx, row.id, prepared.items);
        const [created] = await tx`
          select * from queues_with_content where id = ${row.id}`;
        return created;
      });
      return { queue };
    },
  );

  /**
   * Clone a queue as a new event: same text, cover, category, location and
   * every translation row. The dates are deliberately not copied — a new event
   * gets its own schedule, which is the one thing the owner sets next.
   * Occurrences and staff (operators, monitor) are not copied either.
   * The cover URL is shared (same Storage object) until the owner replaces it.
   */
  app.post<{ Params: { id: string } }>(
    '/api/queues/:id/duplicate',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const sourceRows = await sql<Record<string, unknown>[]>`
        select * from queues where id = ${request.params.id}`;
      const source = sourceRows[0] as
        (Record<string, unknown> & { owner_id: string; mode: string; status: string }) | undefined;
      if (!source) return reply.code(404).send({ error: 'not_found' });
      if (source.owner_id !== request.userId && !(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      // Never attach the clone to an organization the caller does not own
      // (mirrors the create rule); unlisted is the only valid org-less state.
      const organizationId =
        typeof source.organization_id === 'string' &&
        (await getOrgRole(source.organization_id, request.userId)) === 'owner'
          ? source.organization_id
          : null;
      const copy: Record<string, unknown> = {
        owner_id: request.userId,
        organization_id: organizationId,
        visibility: organizationId ? source.visibility : 'unlisted',
        mode: source.mode,
        status: source.mode === 'booking' ? 'paused' : source.status,
        category: source.category,
        capacity: source.capacity,
        verification_method: source.verification_method,
        working_hours: source.working_hours,
        monitor_theme: source.monitor_theme,
        monitor_sound: source.monitor_sound,
        slot_duration: source.slot_duration,
        is_paid: source.is_paid,
        ticket_price: source.ticket_price,
        currency: source.currency,
        timezone: source.timezone,
        calendar_horizon: source.calendar_horizon,
        cover_image_url: source.cover_image_url,
        latitude: source.latitude,
        longitude: source.longitude,
        default_locale: source.default_locale,
      };
      const queue = await sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          insert into queues ${tx(copy)}
          returning id`;
        await tx`
          insert into queue_translations
            (queue_id, locale, name, description, address, city, state_region, postcode,
             country, country_code, updated_by, ai_translated_at, ai_model, ai_content_hash,
             manual_edited_at)
          select ${row.id}, locale, name, description, address, city, state_region, postcode,
                 country, country_code, ${request.userId}, ai_translated_at, ai_model,
                 ai_content_hash, manual_edited_at
          from queue_translations where queue_id = ${request.params.id}`;
        if (source.mode === 'attendance' && source.owner_id === request.userId) {
          const [design] = await tx<{ document: AttendancePageDocument }[]>`
            select document from attendance_page_publications where queue_id = ${request.params.id}`;
          if (design) {
            const document = cloneAttendancePage(design.document, `copy-${row.id}`);
            await tx`insert into attendance_pages (queue_id, draft, draft_revision)
              values (${row.id}, ${tx.json(JSON.parse(JSON.stringify(document)))}, 1)`;
          }
        }
        const [created] = await tx`
          select * from queues_with_content where id = ${row.id}`;
        return created;
      });
      return { queue };
    },
  );

  /** Entrance-monitor staff may change the monitor's own display theme. */
  app.patch<{
    Params: { id: string };
    Body: { monitorTheme?: string };
  }>('/api/queues/:id/monitor-theme', { preHandler: app.requireAuth }, async (request, reply) => {
    const theme = request.body?.monitorTheme;
    if (theme !== 'auto' && theme !== 'light' && theme !== 'dark') {
      return reply.code(400).send({ error: 'invalid_monitor_theme' });
    }
    if (!(await getStaffRole(request.params.id, request.userId))) {
      return reply.code(403).send({ error: 'forbidden' });
    }
    const [row] = await sql<{ monitor_theme: string }[]>`
      update queues set monitor_theme = ${theme} where id = ${request.params.id}
      returning monitor_theme`;
    if (!row) return reply.code(404).send({ error: 'not_found' });
    return { monitor_theme: row.monitor_theme };
  });
}
