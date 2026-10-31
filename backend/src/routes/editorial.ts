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
  currentEditorialCycle,
  editorialCountries,
  editorialPace,
} from '../lib/editorial-import';
import { stableEditorialSourceUrl } from '../lib/editorial-discovery';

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
    const cycle = await currentEditorialCycle();
    const pace = await editorialPace(settings, cycle);
    const [countries, sources, providers, events, runs, scores, languages] = await Promise.all([
      editorialCountries(cycle.id),
      sql`select id,label,url,kind,country_code,language_code,enabled,last_result,last_checked_at from editorial_sources where scope=${config.jobScope} order by kind,label`,
      sql`select id,provider,model,enabled,priority from editorial_providers where scope=${config.jobScope} order by priority,id`,
      sql`select id,country_code,facts,category,topic,translations,status,warnings,published_at,updated_at,usage->'timings' as processing_timings from editorial_events where scope=${config.jobScope} and merged_into is null order by created_at desc limit 100`,
      sql`select id,country_code,language_code,preview,status,event_id,accepted_count,reason,started_at,finished_at from editorial_runs where scope=${config.jobScope} order by started_at desc limit 30`,
      sql`select source_id,country_code,language_code,score,successes,failures from editorial_source_scores where scope=${config.jobScope} order by score desc limit 500`,
      sql`select l.code,l.enabled,(r.published_version=r.version) as published from languages l left join language_resources r on r.code=l.code order by l.sort_order`,
    ]);
    return {
      settings,
      cycle,
      pace,
      scores,
      languages,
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
        await sql`select id,country_code,facts,category,topic,translations,status,warnings,published_at,updated_at,usage->'timings' as processing_timings,count(*) over()::int as total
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
  app.get<{ Querystring: { outcome?: string; offset?: number; q?: string } }>(
    '/api/admin/editorial/decisions',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            outcome: {
              type: 'string',
              enum: ['all', 'accepted', 'duplicate', 'skipped', 'failed'],
            },
            offset: { type: 'integer', minimum: 0 },
            q: { type: 'string', maxLength: 200 },
          },
        },
      },
    },
    async (request) => {
      const { outcome = 'all', offset = 0, q = '' } = request.query;
      const rows =
        await sql`select d.*,e.status as event_status,count(*) over()::int as total from editorial_decisions d left join editorial_events e on e.id=d.event_id where d.scope=${config.jobScope} and (${outcome}='all' or d.outcome=${outcome}) and (${q}='' or d.facts->>'title' ilike ${'%' + q + '%'}) order by d.created_at desc,d.id limit 30 offset ${offset}`;
      let total = rows[0]?.total ?? 0;
      if (!rows.length && offset > 0) {
        const [count] =
          await sql`select count(*)::int as total from editorial_decisions d where d.scope=${config.jobScope} and (${outcome}='all' or d.outcome=${outcome}) and (${q}='' or d.facts->>'title' ilike ${'%' + q + '%'})`;
        total = count.total;
      }
      return { decisions: rows, total };
    },
  );
  app.post<{ Params: { id: string }; Body: { allowDuplicate?: boolean } }>(
    '/api/admin/editorial/decisions/:id/draft',
    {
      schema: {
        params: { type: 'object', properties: { id: uuid } },
        body: {
          type: 'object',
          additionalProperties: false,
          properties: { allowDuplicate: { type: 'boolean' } },
        },
      },
    },
    async (request, reply) => {
      const [row] =
        await sql`select * from editorial_decisions where id=${request.params.id} and scope=${config.jobScope}`;
      if (!row) return reply.code(404).send({ error: 'not_found' });
      if (row.event_id) return reply.code(409).send({ error: 'already_has_article' });
      return runEditorialImport({
        preview: true,
        country: row.country_code,
        facts: row.facts,
        allowDuplicate: request.body.allowDuplicate ?? false,
        decisionId: row.id,
      });
    },
  );
  app.patch<{
    Body: {
      enabled?: boolean;
      use_system_models?: boolean;
      daily_limit?: number;
      attempts_per_day?: number;
      auto_pace?: boolean;
      indexing_enabled?: boolean;
    };
  }>(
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
            attempts_per_day: { type: 'integer', minimum: 1, maximum: 100 },
            auto_pace: { type: 'boolean' },
            indexing_enabled: { type: 'boolean' },
          },
        },
      },
    },
    async (request) => {
      await editorialSettings();
      const b = request.body;
      await sql.begin(async (tx) => {
        await tx`update editorial_settings set enabled=coalesce(${b.enabled ?? null},enabled),use_system_models=coalesce(${b.use_system_models ?? null},use_system_models),
      attempts_per_day=coalesce(${b.attempts_per_day ?? b.daily_limit ?? null},attempts_per_day),auto_pace=coalesce(${b.auto_pace ?? null},auto_pace),indexing_enabled=coalesce(${b.indexing_enabled ?? null},indexing_enabled),daily_limit=coalesce(${b.daily_limit ?? null},daily_limit),daily_attempt_limit=case when ${b.daily_limit ?? null}::int is null then daily_attempt_limit else ${b.daily_limit ?? 2}*4 end,updated_at=now() where scope=${config.jobScope}`;
        if (b.indexing_enabled !== undefined)
          await tx`update editorial_events set is_indexable=${b.indexing_enabled} where scope=${config.jobScope} and merged_into is null`;
      });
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
  app.post<{
    Body: { label: string; url: string; country?: string; language?: string; kind?: string };
  }>(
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
            language: { type: 'string', pattern: '^[a-z]{2,3}(-[A-Za-z]{2,4})?$' },
            kind: { type: 'string', enum: ['html', 'rss', 'jsonld'] },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const url = stableEditorialSourceUrl(request.body.url);
        if (request.body.country) {
          const [country] =
            await sql`select code from editorial_countries where code=${request.body.country}`;
          if (!country) return reply.code(400).send({ error: 'invalid_country' });
        }
        const [row] =
          await sql`insert into editorial_sources(scope,label,url,country_code,language_code,kind) values(${config.jobScope},${request.body.label},${url},${request.body.country ?? null},${request.body.language ?? null},${request.body.kind ?? 'html'}) on conflict(scope,url) do update set enabled=true returning id`;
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
              maxItems: 64,
              items: { type: 'string', pattern: '^[a-z]{2,3}(-[A-Za-z]{2,4})?$' },
            },
            enabled: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) => {
      const b = request.body;
      const locales = b.locales ? [...new Set(['en', ...b.locales])] : null;
      if (locales) {
        const supported = new Set(
          (await sql<{ code: string }[]>`select code from languages`).map(
            (language) => language.code,
          ),
        );
        const missing = locales.filter((locale) => !supported.has(locale));
        if (missing.length)
          return reply
            .code(400)
            .send({ error: 'unsupported_content_languages', languages: missing });
      }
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
    async (request) => runEditorialImport({ ...request.body, manual: true }),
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
            translations: { type: 'object', maxProperties: 64 },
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
      const changes =
        request.body.translations ||
        request.body.category !== undefined ||
        request.body.topic !== undefined
          ? {
              translations: request.body.translations,
              category: request.body.category,
              topic: request.body.topic,
            }
          : undefined;
      if (changes && event.published_at)
        return reply.code(409).send({ error: 'article_immutable' });
      if (request.body.status === 'published' && !event.published_at) {
        try {
          const reason = await publishEditorialDraft(event.id, changes);
          return reason ? reply.code(409).send({ error: reason }) : { ok: true };
        } catch {
          return reply.code(400).send({ error: 'invalid_editorial' });
        }
      }
      if (changes)
        try {
          const updated = await updateEditorialText(
            event.id,
            changes.translations ?? event.translations,
            changes.category ?? event.category,
            changes.topic ?? event.topic,
          );
          if (!updated.length) return reply.code(409).send({ error: 'article_immutable' });
        } catch {
          return reply.code(400).send({ error: 'invalid_editorial' });
        }
      if (request.body.status) {
        await sql`update editorial_events set status=${request.body.status},updated_at=now() where id=${event.id}`;
      }
      return { ok: true };
    },
  );
}
