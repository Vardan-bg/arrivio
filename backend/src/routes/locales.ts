import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { hashJson, publishAll, publishLanguage } from '../lib/locales';
import { isAdmin } from '../lib/orgs';

/**
 * Admin-only UI locale publishing. The generated locale JSON is saved to PG
 * (source), then published as a versioned public object in the `locales`
 * Storage bucket + a refreshed manifest (delivery). The app and the static SEO
 * export both read from Storage.
 */
export async function localeRoutes(app: FastifyInstance) {
  app.put<{ Params: { code: string }; Body: { resources?: unknown } }>(
    '/api/admin/language-resources/:code',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const { code } = request.params;
      const resources = request.body?.resources;
      if (!resources || typeof resources !== 'object' || Array.isArray(resources)) {
        return reply.code(400).send({ error: 'resources_required' });
      }
      const [lang] = await sql<{ code: string }[]>`
        select code from languages where code = ${code}`;
      if (!lang) return reply.code(404).send({ error: 'unknown_language' });

      const version = hashJson(resources);
      await sql`
        insert into language_resources (code, data, version, updated_by, updated_at)
        values (${code}, ${sql.json(resources as never)}, ${version}, ${request.userId}, now())
        on conflict (code) do update set
          data = excluded.data, version = excluded.version,
          updated_by = excluded.updated_by, updated_at = now()`;
      return { ok: true, version };
    },
  );

  app.post<{ Params: { code: string } }>(
    '/api/admin/language-resources/:code/publish',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      try {
        await publishLanguage(request.params.code);
      } catch (err) {
        request.log.error(err);
        return reply.code(502).send({ error: 'publish_failed' });
      }
      return { ok: true };
    },
  );

  app.post(
    '/api/admin/language-resources/publish-all',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      try {
        const codes = await publishAll();
        return { ok: true, codes };
      } catch (err) {
        request.log.error(err);
        return reply.code(502).send({ error: 'publish_failed' });
      }
    },
  );
}
