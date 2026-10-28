import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { isAdmin } from '../lib/orgs';
import { config } from '../config';
import { editorialSettings } from '../lib/editorial-import';
import { refreshManifest } from '../lib/locales';

type PageType = 'static' | 'organization' | 'queue' | 'event' | 'editorial';
const PAGE_TYPES: PageType[] = ['static', 'organization', 'queue', 'event', 'editorial'];

type CatalogQuery = {
  pageType?: string;
  q?: string;
  indexable?: string;
  limit?: string;
  offset?: string;
};

/**
 * Shared UNION of every page with its indexing state. `event` inherits its
 * queue's flag (events have no per-occurrence indexing). Always-noindex routes
 * (auth screens, booking actions, private areas) are listed for visibility with
 * `toggleable = false`.
 */
const PAGES_CTE = sql`
  with pages as (
    select 'static' as page_type, route_id as id,
           replace(route_id, 'static:', '') as name, replace(route_id, 'static:', '') as path,
           is_indexable, updated_at, true as toggleable
    from static_route_indexing
    where route_id !~ '^static:/browse/org(/|$)'
    union all
    select 'organization', o.id::text, coalesce(o.name, ''), '/org/' || o.id,
           o.is_indexable, o.updated_at, true
    from organizations_with_content o where o.status = 'confirmed'
    union all
    select 'queue', q.id::text, coalesce(q.name, ''), '/queues/' || q.id,
           q.is_indexable, q.updated_at, true
    from queues_with_content q
    where q.status = 'active' and q.visibility = 'listed' and q.organization_id is not null
      and q.mode in ('booking', 'queue')
    union all
    select 'event', ao.id::text, coalesce(q.name, ''), '/events/' || ao.id,
           q.is_indexable, ao.updated_at, true
    from attendance_occurrences ao join queues_with_content q on q.id = ao.queue_id
    where ao.status = 'active' and q.mode = 'attendance'
    union all
    select 'editorial',e.id::text,coalesce(e.translations->'en'->>'title',e.facts->>'title'),'/news/'||e.id,e.is_indexable,e.updated_at,true
    from editorial_events e where e.scope=${config.jobScope} and e.status='published' and e.merged_into is null
    union all
    select 'static', 'noindex:' || v.path, v.path, v.path, false, now(), false
    from (values
      ('/sign-in'), ('/sign-up'), ('/queues/*/book'), ('/queues/*/watch'),
      ('/admin'), ('/owner'), ('/operator'), ('/monitor'), ('/user'), ('/account'),
      ('/organizations'), ('/invitations'), ('/payment'), ('/verify')
    ) as v(path)
  )`;

export async function seoRoutes(app: FastifyInstance) {
  app.get<{ Querystring: CatalogQuery }>(
    '/api/seo/catalog',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const { pageType, q, indexable } = request.query;
      const type = pageType && PAGE_TYPES.includes(pageType as PageType) ? pageType : null;
      const search = q?.trim() ? q.trim() : null;
      const indexFilter = indexable === 'true' ? true : indexable === 'false' ? false : null;
      const limit = Math.min(Math.max(Number(request.query.limit) || 50, 1), 200);
      const offset = Math.max(Number(request.query.offset) || 0, 0);
      const like = search ? `%${search}%` : null;

      const items = await sql`
        ${PAGES_CTE}
        select page_type as "pageType", id, name, path, is_indexable as "isIndexable",
               updated_at as "updatedAt", toggleable from pages
        where (${type}::text is null or page_type = ${type})
          and (${like}::text is null or name ilike ${like})
          and (${indexFilter}::boolean is null or is_indexable = ${indexFilter})
        order by page_type, name
        limit ${limit} offset ${offset}`;

      const [{ total }] = await sql<{ total: number }[]>`
        ${PAGES_CTE}
        select count(*)::int as total from pages
        where (${type}::text is null or page_type = ${type})
          and (${like}::text is null or name ilike ${like})
          and (${indexFilter}::boolean is null or is_indexable = ${indexFilter})`;

      const [editorial] =
        await sql`select indexing_enabled from editorial_settings where scope=${config.jobScope}`;
      return { items, total, editorialEnabled: editorial?.indexing_enabled ?? true };
    },
  );

  app.patch<{ Body: { pageType?: string; id?: string; isIndexable?: boolean } }>(
    '/api/admin/indexing',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const { pageType, id, isIndexable } = request.body ?? {};
      if (!pageType || !PAGE_TYPES.includes(pageType as PageType) || !id) {
        return reply.code(400).send({ error: 'invalid_page' });
      }
      if (typeof isIndexable !== 'boolean') {
        return reply.code(400).send({ error: 'isIndexable_required' });
      }

      if (pageType === 'editorial') {
        await editorialSettings();
        if (id === 'all')
          await sql.begin(async (tx) => {
            await tx`update editorial_settings set indexing_enabled=${isIndexable} where scope=${config.jobScope}`;
            await tx`update editorial_events set is_indexable=${isIndexable} where scope=${config.jobScope} and merged_into is null`;
          });
        else {
          const rows =
            await sql`update editorial_events set is_indexable=${isIndexable} where id=${id} and scope=${config.jobScope} and merged_into is null returning id`;
          if (!rows.length) return reply.code(404).send({ error: 'not_found' });
        }
      } else if (pageType === 'static') {
        if (/^static:\/browse\/org(?:\/|$)/.test(id))
          return reply.code(400).send({ error: 'retired_page' });
        const rows = await sql`
          update static_route_indexing
          set is_indexable = ${isIndexable}, updated_at = now()
          where route_id = ${id} returning route_id`;
        if (!rows[0]) return reply.code(404).send({ error: 'not_found' });
      } else if (pageType === 'organization') {
        const rows = await sql`
          update organizations set is_indexable = ${isIndexable}, updated_at = now()
          where id = ${id} returning id`;
        if (!rows[0]) return reply.code(404).send({ error: 'not_found' });
      } else if (pageType === 'queue') {
        const rows = await sql`
          update queues set is_indexable = ${isIndexable}, updated_at = now()
          where id = ${id} and mode in ('booking', 'queue') returning id`;
        if (!rows[0]) return reply.code(404).send({ error: 'not_found' });
      } else {
        // event inherits its queue's flag.
        const rows = await sql`
          update queues q set is_indexable = ${isIndexable}, updated_at = now()
          from attendance_occurrences ao
          where ao.id = ${id} and q.id = ao.queue_id and q.mode = 'attendance'
          returning q.id`;
        if (!rows[0]) return reply.code(404).send({ error: 'not_found' });
      }
      return { pageType, id, isIndexable };
    },
  );

  app.post<{
    Body: {
      code?: string;
      englishName?: string;
      nativeName?: string;
      flag?: string;
      rtl?: boolean;
    };
  }>('/api/admin/languages', { preHandler: app.requireAuth }, async (request, reply) => {
    if (!(await isAdmin(request.userId))) {
      return reply.code(403).send({ error: 'forbidden' });
    }
    const { code, englishName, nativeName, flag, rtl } = request.body ?? {};
    if (!code || !englishName || !nativeName) {
      return reply.code(400).send({ error: 'code_and_names_required' });
    }
    const rows = await sql`
      insert into languages (code, english_name, native_name, flag, rtl, sort_order)
      values (${code}, ${englishName}, ${nativeName}, ${flag ?? null}, ${rtl ?? false}, 500)
      on conflict (code) do update
        set english_name = excluded.english_name,
            native_name = excluded.native_name,
            flag = excluded.flag,
            rtl = excluded.rtl
      returning code, english_name, native_name, flag, rtl, enabled, sort_order`;
    return { language: rows[0] };
  });

  app.patch<{ Params: { code: string }; Body: { enabled?: unknown } }>(
    '/api/admin/languages/:code',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const enabled = request.body?.enabled;
      if (typeof enabled !== 'boolean') {
        return reply.code(400).send({ error: 'enabled_required' });
      }
      // The static export always requires the default locale; allowing it to be
      // disabled would make the API state contradict `resolveBuildLanguages`.
      if (request.params.code === 'en' && enabled === false) {
        return reply.code(400).send({ error: 'cannot_disable_default_language' });
      }
      const rows = await sql`
        update languages set enabled = ${enabled}
        where code = ${request.params.code}
        returning code, english_name, native_name, flag, rtl, enabled, sort_order`;
      if (!rows[0]) return reply.code(404).send({ error: 'unknown_language' });
      try {
        // Enabled/published rows become live immediately in the manifest;
        // disabled rows disappear from it. SEO HTML still needs a rebuild.
        await refreshManifest();
      } catch (err) {
        request.log.error(err);
        return reply.code(502).send({ error: 'manifest_refresh_failed' });
      }
      return { language: rows[0] };
    },
  );
}
