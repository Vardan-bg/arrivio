import type { FastifyInstance } from 'fastify';
import { sql } from '../db';
import { config } from '../config';
import { isAdmin } from '../lib/orgs';
import { BASE_URLS } from '../lib/ai';
import {
  addEditorialProvider,
  editorialSettings,
  runEditorialImport,
  updateEditorialText,
  publishEditorialDraft,
} from '../lib/editorial-import';
import { normalizedUrl } from '../lib/editorial-content';

const uuid = { type: 'string', format: 'uuid' } as const;
export async function editorialRoutes(app: FastifyInstance) {
  // All editorial writes go through this authenticated admin boundary, never PostgREST.
  app.addHook('preHandler', async (request, reply) => {
    await app.requireAuth(request, reply);
    if (reply.sent) return;
    if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
  });
  app.get('/api/admin/editorial', async () => {
    const settings = await editorialSettings();
    const [countries, sources, providers, events, runs] = await Promise.all([
      sql`select c.*,(select count(*)::int from editorial_events e where e.scope=${config.jobScope} and e.country_code=c.code and e.published_at is not null and e.merged_into is null) as published_count from editorial_countries c order by c.name`,
      sql`select id,label,url,kind,country_code,enabled,last_result,last_checked_at from editorial_sources where scope=${config.jobScope} order by kind,label`,
      sql`select id,provider,model,enabled,priority from editorial_providers where scope=${config.jobScope} order by priority,id`,
      sql`select id,country_code,facts,category,topic,translations,status,warnings,published_at,updated_at from editorial_events where scope=${config.jobScope} and merged_into is null order by created_at desc limit 100`,
      sql`select id,country_code,preview,status,event_id,reason,started_at,finished_at from editorial_runs where scope=${config.jobScope} order by started_at desc limit 30`,
    ]);
    return {
      settings,
      countries,
      sources,
      providers,
      events,
      runs,
      providerOptions: Object.keys(BASE_URLS),
    };
  });
  app.get<{ Querystring: { q?: string; status?: string; offset?: number; limit?: number } }>(
    '/api/admin/editorial/events',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            q: { type: 'string', maxLength: 200 },
            status: {
              type: 'string',
              enum: ['all', 'draft', 'published', 'disabled', 'attention'],
            },
            offset: { type: 'integer', minimum: 0 },
            limit: { type: 'integer', minimum: 1, maximum: 50 },
          },
        },
      },
    },
    async (request) => {
      const { q = '', status = 'all', offset = 0, limit = 20 } = request.query;
      const rows =
        await sql`select id,country_code,facts,category,topic,translations,status,warnings,published_at,updated_at,count(*) over()::int as total
      from editorial_events where scope=${config.jobScope} and merged_into is null
      and (${status}='all' or (${status}='attention' and cardinality(warnings)>0) or status=${status})
      and (${q}='' or facts->>'title' ilike ${'%' + q + '%'} or translations->'en'->>'title' ilike ${'%' + q + '%'})
      order by created_at desc,id limit ${limit} offset ${offset}`;
      let total = rows[0]?.total ?? 0;
      if (!rows.length && offset > 0) {
        const [count] =
          await sql`select count(*)::int as total from editorial_events where scope=${config.jobScope} and merged_into is null
        and (${status}='all' or (${status}='attention' and cardinality(warnings)>0) or status=${status})
        and (${q}='' or facts->>'title' ilike ${'%' + q + '%'} or translations->'en'->>'title' ilike ${'%' + q + '%'})`;
        total = count.total;
      }
      return { events: rows, total };
    },
  );
  app.patch<{ Body: { enabled?: boolean; use_system_models?: boolean; daily_limit?: number } }>(
    '/api/admin/editorial/settings',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            enabled: { type: 'boolean' },
            use_system_models: { type: 'boolean' },
            daily_limit: { type: 'integer', minimum: 1, maximum: 100 },
          },
        },
      },
    },
    async (request) => {
      await editorialSettings();
      const b = request.body;
      await sql`update editorial_settings set enabled=coalesce(${b.enabled ?? null},enabled),use_system_models=coalesce(${b.use_system_models ?? null},use_system_models),
      daily_limit=coalesce(${b.daily_limit ?? null},daily_limit),daily_attempt_limit=case when ${b.daily_limit ?? null}::int is null then daily_attempt_limit else ${b.daily_limit ?? 2}*4 end,updated_at=now() where scope=${config.jobScope}`;
      return editorialSettings();
    },
  );
  app.post<{ Body: { provider: string; model: string; key: string; priority?: number } }>(
    '/api/admin/editorial/providers',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['provider', 'model', 'key'],
          properties: {
            provider: { type: 'string', enum: Object.keys(BASE_URLS) },
            model: { type: 'string', minLength: 1, maxLength: 200 },
            key: { type: 'string', minLength: 1, maxLength: 2000 },
            priority: { type: 'integer', minimum: 0, maximum: 100 },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        return await addEditorialProvider(request.body);
      } catch {
        return reply.code(400).send({ error: 'invalid_provider' });
      }
    },
  );
  app.patch<{ Params: { id: string }; Body: { enabled: boolean } }>(
    '/api/admin/editorial/providers/:id',
    {
      schema: {
        params: { type: 'object', properties: { id: uuid } },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enabled'],
          properties: { enabled: { type: 'boolean' } },
        },
      },
    },
    async (request) => {
      await sql`update editorial_providers set enabled=${request.body.enabled} where id=${request.params.id} and scope=${config.jobScope}`;
      return { ok: true };
    },
  );
  app.delete<{ Params: { id: string } }>(
    '/api/admin/editorial/providers/:id',
    { schema: { params: { type: 'object', properties: { id: uuid } } } },
    async (request) => {
      await sql`delete from editorial_providers where id=${request.params.id} and scope=${config.jobScope}`;
      return { ok: true };
    },
  );
  app.post<{ Body: { label: string; url: string; country?: string } }>(
    '/api/admin/editorial/sources',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['label', 'url'],
          properties: {
            label: { type: 'string', minLength: 1, maxLength: 150 },
            url: { type: 'string', maxLength: 2000 },
            country: { type: 'string', pattern: '^[A-Z]{2}$' },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const url = normalizedUrl(request.body.url);
        if (request.body.country) {
          const [country] =
            await sql`select code from editorial_countries where code=${request.body.country}`;
          if (!country) return reply.code(400).send({ error: 'invalid_country' });
        }
        const [row] =
          await sql`insert into editorial_sources(scope,label,url,country_code) values(${config.jobScope},${request.body.label},${url},${request.body.country ?? null}) on conflict(scope,url) do update set enabled=true returning id`;
        return row;
      } catch {
        return reply.code(400).send({ error: 'invalid_source' });
      }
    },
  );
  app.patch<{ Params: { id: string }; Body: { enabled: boolean } }>(
    '/api/admin/editorial/sources/:id',
    {
      schema: {
        params: { type: 'object', properties: { id: uuid } },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enabled'],
          properties: { enabled: { type: 'boolean' } },
        },
      },
    },
    async (request) => {
      await sql`update editorial_sources set enabled=${request.body.enabled} where id=${request.params.id} and scope=${config.jobScope}`;
      return { ok: true };
    },
  );
  app.delete<{ Params: { id: string } }>(
    '/api/admin/editorial/sources/:id',
    { schema: { params: { type: 'object', properties: { id: uuid } } } },
    async (request) => {
      await sql`delete from editorial_sources where id=${request.params.id} and scope=${config.jobScope}`;
      return { ok: true };
    },
  );
  app.patch<{
    Params: { code: string };
    Body: { quota?: number; locales?: string[]; enabled?: boolean };
  }>(
    '/api/admin/editorial/countries/:code',
    {
      schema: {
        params: { type: 'object', properties: { code: { type: 'string', pattern: '^[A-Z]{2}$' } } },
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            quota: { type: 'integer', minimum: 1, maximum: 20 },
            locales: {
              type: 'array',
              minItems: 1,
              maxItems: 4,
              items: { type: 'string', pattern: '^[a-z]{2,3}(-[A-Za-z]{2,4})?$' },
            },
            enabled: { type: 'boolean' },
          },
        },
      },
    },
    async (request) => {
      const b = request.body;
      const locales = b.locales ? [...new Set(['en', ...b.locales])] : null;
      await sql`update editorial_countries set quota=coalesce(${b.quota ?? null},quota),enabled=coalesce(${b.enabled ?? null},enabled),locales=coalesce(${locales},locales) where code=${request.params.code}`;
      return { ok: true };
    },
  );
  app.post<{ Body: { preview?: boolean; country?: string } }>(
    '/api/admin/editorial/run',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            preview: { type: 'boolean' },
            country: { type: 'string', pattern: '^[A-Z]{2}$' },
          },
        },
      },
    },
    async (request) => runEditorialImport(request.body),
  );
  app.patch<{
    Params: { id: string };
    Body: {
      status?: 'published' | 'disabled';
      translations?: Record<string, unknown>;
      category?: string;
      topic?: string;
    };
  }>(
    '/api/admin/editorial/events/:id',
    {
      schema: {
        params: { type: 'object', properties: { id: uuid } },
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            status: { type: 'string', enum: ['published', 'disabled'] },
            translations: { type: 'object', maxProperties: 4 },
            category: { type: 'string', maxLength: 40 },
            topic: { type: 'string', maxLength: 80 },
          },
        },
      },
    },
    async (request, reply) => {
      const [event] =
        await sql`select * from editorial_events where id=${request.params.id} and scope=${config.jobScope}`;
      if (!event || event.merged_into) return reply.code(404).send({ error: 'not_found' });
      if (request.body.translations)
        try {
          await updateEditorialText(
            event.id,
            request.body.translations,
            request.body.category ?? event.category,
            request.body.topic ?? event.topic,
          );
        } catch {
          return reply.code(400).send({ error: 'invalid_editorial' });
        }
      if (request.body.status) {
        if (request.body.status === 'published' && !event.published_at) {
          const reason = await publishEditorialDraft(event.id);
          return reason ? reply.code(409).send({ error: reason }) : { ok: true };
        }
        await sql`update editorial_events set status=${request.body.status},updated_at=now() where id=${event.id}`;
      }
      return { ok: true };
    },
  );
}
