import { FastifyInstance } from 'fastify';
import { sql } from '../db';
import { config } from '../config';
import { initPayment } from '../lib/ameria';
import { getOrgRole, getMyOrganization, canReview } from '../lib/orgs';
import { loadCanonical, mergeAndSaveTranslation, TRANSLATION_FIELDS } from '../lib/translations';

/** Language-independent org fields that live on the entity row. */
const EDITABLE = [
  'logo_svg',
  'category',
  'latitude',
  'longitude',
  'contact_email',
  'contact_phone',
  'website',
  'registration_id',
] as const;

/** Translatable text fields (`TRANSLATION_FIELDS`) are written as an
 *  `organization_translations` row for the entity's source locale. */

/**
 * Auto-generated / placeholder names must not pass review. The org is created
 * by trigger `handle_new_queue_owner` as "<first name> organization", so a name
 * still equal to that (or otherwise obviously a stub) means the owner never
 * customized it.
 */
function isPlaceholderName(name: string | null | undefined, firstName?: string | null): boolean {
  const n = (name ?? '').trim().toLowerCase();
  if (!n) return true;
  const auto = `${(firstName?.trim() || 'My').toLowerCase()} organization`;
  return n === auto || n === 'my organization' || /^org[-_]/.test(n);
}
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
  'is_indexable',
  'created_at',
  'updated_at',
  // The source language is fixed at creation: changing it would orphan the
  // source-locale translation row every read falls back to.
  'default_locale',
];

/** These fields are also protected by organization_private_fields in PostgREST.
 * Backend DB access bypasses RLS, so queue staff need the same public projection. */
const PRIVATE_ORG_FIELDS = [
  'subscription_tier',
  'subscription_start',
  'subscription_end',
  'commission_rate',
  'flat_fee',
  'submitted_at',
  'reviewed_at',
  'review_note',
  'registration_id',
] as const;

/** Text fields present in a request body (merged into the source row). */
function contentFields(body: Record<string, unknown>): Record<string, string> {
  const content: Record<string, string> = {};
  for (const field of TRANSLATION_FIELDS) {
    const value = body[field];
    if (typeof value === 'string') content[field] = value;
  }
  return content;
}

export async function orgRoutes(app: FastifyInstance) {
  app.post<{ Body: Record<string, unknown> }>(
    '/api/orgs',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const body = request.body ?? {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) {
        return reply.code(400).send({ error: 'name is required' });
      }
      if (await getMyOrganization(request.userId)) {
        return reply.code(409).send({ error: 'org_exists' });
      }
      // `default_locale` is the source language: the text is stored as that
      // locale's translation row and every other language is generated from it.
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
        default_locale: defaultLocale,
      };
      for (const k of EDITABLE) {
        if (body[k] !== undefined) data[k] = body[k];
      }
      // `logoSvg` is the client-facing alias for the `logo_svg` column.
      if (body.logoSvg !== undefined) data.logo_svg = body.logoSvg;
      const content = contentFields(body);
      content.name = name;
      const org = await sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          insert into organizations ${tx(data)}
          returning id`;
        await tx`
          insert into organization_translations
            (organization_id, locale, name, description, address, city, state_region, postcode,
             country, country_code, updated_by)
          values (${row.id}, ${defaultLocale}, ${content.name}, ${content.description ?? null},
                  ${content.address ?? null}, ${content.city ?? null}, ${content.state_region ?? null},
                  ${content.postcode ?? null}, ${content.country ?? null},
                  ${content.country_code ?? null}, ${request.userId})`;
        const [created] = await tx`
          select * from organizations_with_content where id = ${row.id}`;
        return created;
      });
      await sql`update profiles set is_queue_owner = true where id = ${request.userId}`;
      return { org };
    },
  );

  app.get('/api/orgs', { preHandler: app.requireAuth }, async (request) => {
    const rows = await sql`
      select * from organizations_with_content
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
      const rows = await sql<
        {
          status: string;
          name: string | null;
          category: string | null;
          country: string | null;
          city: string | null;
          address: string | null;
          contact_email: string | null;
          first_name: string | null;
        }[]
      >`
        select o.status, o.name, o.category, o.country, o.city, o.address, o.contact_email,
               p.first_name
        from organizations_with_content o join profiles p on p.id = o.owner_id
        where o.id = ${id}`;
      const org = rows[0];
      if (!org) return reply.code(404).send({ error: 'not_found' });
      if (org.status === 'confirmed') {
        return reply.code(409).send({ error: 'already_confirmed' });
      }
      if (org.status === 'pending') {
        return reply.code(409).send({ error: 'already_pending' });
      }
      // Reviewer needs identity + accountability + real content to decide
      // whether this org's queues may become publicly discoverable.
      const missing: string[] = [];
      if (isPlaceholderName(org.name, org.first_name)) missing.push('name');
      if (!org.category?.trim()) missing.push('category');
      if (!org.country?.trim()) missing.push('country');
      if (!org.city?.trim()) missing.push('city');
      if (!org.address?.trim()) missing.push('address');
      if (!org.contact_email?.trim()) missing.push('contact_email');
      const queueRows = await sql<{ count: number }[]>`
        select count(*)::int as count from queues where organization_id = ${id}`;
      if ((queueRows[0]?.count ?? 0) < 1) missing.push('queue');
      if (missing.length > 0) {
        return reply.code(400).send({ error: 'org_incomplete', missing });
      }
      const updated = await sql`
        update organizations
        set status = 'pending', submitted_at = now(), reviewed_at = null, review_note = null
        where id = ${id}
        returning *`;
      return { org: updated[0] };
    },
  );

  app.get<{
    Querystring: {
      status?: string;
      category?: string;
      q?: string;
      limit?: string;
      offset?: string;
    };
  }>('/api/admin/orgs', { preHandler: app.requireAuth }, async (request, reply) => {
    if (!(await canReview(request.userId))) {
      return reply.code(403).send({ error: 'forbidden' });
    }
    const status = request.query.status?.trim() || null;
    const category = request.query.category?.trim() || null;
    const search = request.query.q?.trim() || null;
    const limit = Math.min(Math.max(Number(request.query.limit) || 50, 1), 100);
    const offset = Math.max(Number(request.query.offset) || 0, 0);
    const rows = await sql`
      select o.*, u.email as owner_email,
        (select count(*)::int from queues q where q.organization_id = o.id) as queue_count,
        count(*) over()::int as total_count
      from organizations_with_content o join auth.users u on u.id = o.owner_id
      where (${status}::text is null or o.status = ${status})
        and (${category}::text is null or o.category = ${category})
        and (${search}::text is null or o.name ilike '%' || ${search} || '%')
      order by o.submitted_at asc nulls last, o.created_at asc
      limit ${limit} offset ${offset}`;
    const total = (rows[0] as { total_count?: number } | undefined)?.total_count ?? 0;
    return { orgs: rows, total };
  });

  // Review bundle: org + its queues as the reviewer will see them published.
  app.get<{ Params: { id: string } }>(
    '/api/admin/orgs/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await canReview(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const orgRows = await sql`
        select o.*, u.email as owner_email
        from organizations_with_content o join auth.users u on u.id = o.owner_id
        where o.id = ${request.params.id}`;
      if (!orgRows[0]) return reply.code(404).send({ error: 'not_found' });
      const queues = await sql`
        select id, name, description, mode, status, category, city, address,
               visibility, working_hours, cover_image_url, slot_duration, capacity,
               is_paid, ticket_price, currency
        from queues_with_content
        where organization_id = ${request.params.id}
        order by created_at desc`;
      // Duplicate check: other organizations within 1 km (needs coordinates,
      // which the geocoder fills in). Helps the reviewer spot the same business
      // registered twice.
      const nearby = await sql`
        select * from (
          select o.id, o.name, o.status, o.city, o.address,
                 round((6371 * acos(least(1, greatest(-1,
                   sin(radians(t.latitude)) * sin(radians(o.latitude))
                   + cos(radians(t.latitude)) * cos(radians(o.latitude))
                     * cos(radians(o.longitude - t.longitude))
                 ))))::numeric, 2) as distance_km
          from organizations_with_content o, (select latitude, longitude from organizations where id = ${request.params.id}) t
          where o.id <> ${request.params.id}
            and t.latitude is not null and t.longitude is not null
            and o.latitude is not null and o.longitude is not null
        ) s
        where s.distance_km < 1
        order by s.distance_km
        limit 10`;
      return { org: orgRows[0], queues, nearby };
    },
  );

  app.patch<{ Params: { id: string }; Body: { status?: string; note?: string } }>(
    '/api/admin/orgs/:id/status',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await canReview(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const { status, note } = request.body ?? {};
      if (
        status !== 'confirmed' &&
        status !== 'rejected' &&
        status !== 'pending' &&
        status !== 'draft'
      ) {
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
      const rows =
        await sql`select * from organizations_with_content where id = ${request.params.id}`;
      if (!rows[0]) {
        return reply.code(404).send({ error: 'not_found' });
      }
      const org = { ...rows[0] };
      if (role !== 'owner') for (const field of PRIVATE_ORG_FIELDS) org[field] = null;
      return { org };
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
      const content = contentFields(body);
      if (Object.keys(data).length === 0 && Object.keys(content).length === 0) {
        return reply.code(400).send({ error: 'no_editable_fields' });
      }
      const org = await sql.begin(async (tx) => {
        if (Object.keys(data).length > 0) {
          await tx`
            update organizations set ${tx(data)}
            where id = ${request.params.id}`;
        }
        if (Object.keys(content).length > 0) {
          const canonical = await loadCanonical('org', request.params.id, tx);
          if (!canonical) return null;
          const saved = await mergeAndSaveTranslation(
            'org',
            request.params.id,
            canonical.defaultLocale,
            content,
            request.userId,
            { db: tx },
          );
          // Source-content edits bump the entity's updated_at (sitemap lastmod).
          if (saved.changed) {
            await tx`update organizations set updated_at = now() where id = ${request.params.id}`;
          }
        }
        const [row] = await tx`
          select * from organizations_with_content where id = ${request.params.id}`;
        return row ?? null;
      });
      if (!org) return reply.code(404).send({ error: 'not_found' });
      return { org };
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
