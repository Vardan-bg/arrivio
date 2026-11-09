import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import {
  deleteLanguageTerm,
  listLanguageTerms,
  upsertLanguageTerm,
} from '../lib/language-terms';
import {
  getLanguageResource,
  listLanguageResources,
  publishAll,
  publishLanguage,
  saveLanguageResource,
  unpublishLanguage,
} from '../lib/locales';
import { isAdmin } from '../lib/orgs';

/**
 * Admin-only UI locale publishing. The generated locale JSON is saved to PG
 * (draft, source of truth), then published as a versioned public object in the
 * `locales` Storage bucket + a refreshed manifest (delivery). The app and the
 * static SEO export both read from Storage.
 */
export async function localeRoutes(app: FastifyInstance) {
  /** Draft state for every stored language (drives the admin panel). */
  app.get(
    '/api/admin/language-resources',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      return { resources: await listLanguageResources() };
    },
  );

  /** One stored draft including its data (download). */
  app.get<{ Params: { code: string } }>(
    '/api/admin/language-resources/:code',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const resource = await getLanguageResource(request.params.code);
      if (!resource) return reply.code(404).send({ error: 'not_found' });
      return { resource };
    },
  );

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

      const version = await saveLanguageResource(code, resources, request.userId);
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
      const [language] = await sql<{ enabled: boolean }[]>`
        select enabled from languages where code = ${request.params.code}`;
      if (!language) return reply.code(404).send({ error: 'unknown_language' });
      if (!language.enabled) return reply.code(409).send({ error: 'language_disabled' });
      try {
        await publishLanguage(request.params.code);
      } catch (err) {
        request.log.error(err);
        return reply.code(502).send({ error: 'publish_failed' });
      }
      return { ok: true };
    },
  );

  app.post<{ Params: { code: string } }>(
    '/api/admin/language-resources/:code/unpublish',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      try {
        await unpublishLanguage(request.params.code);
      } catch (err) {
        request.log.error(err);
        return reply.code(502).send({ error: 'unpublish_failed' });
      }
      return { ok: true };
    },
  );

  /** Admin-curated terminology injected into future locale generations. */
  app.get<{ Querystring: { code?: string } }>(
    '/api/admin/language-terms',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      return { terms: await listLanguageTerms(request.query.code?.trim() || undefined) };
    },
  );

  app.put<{ Params: { code: string }; Body: { source?: unknown; translation?: unknown } }>(
    '/api/admin/language-terms/:code',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const { code } = request.params;
      const source = typeof request.body?.source === 'string' ? request.body.source.trim() : '';
      const translation =
        typeof request.body?.translation === 'string' ? request.body.translation.trim() : '';
      if (!source || !translation || source.length > 200 || translation.length > 200) {
        return reply.code(400).send({ error: 'term_invalid' });
      }
      const [lang] = await sql<{ code: string }[]>`
        select code from languages where code = ${code}`;
      if (!lang) return reply.code(404).send({ error: 'unknown_language' });
      await upsertLanguageTerm(code, source, translation);
      return { ok: true };
    },
  );

  app.delete<{ Params: { code: string }; Body: { source?: unknown } }>(
    '/api/admin/language-terms/:code',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const source = typeof request.body?.source === 'string' ? request.body.source.trim() : '';
      if (!source) return reply.code(400).send({ error: 'term_invalid' });
      const removed = await deleteLanguageTerm(request.params.code, source);
      if (!removed) return reply.code(404).send({ error: 'not_found' });
      return { ok: true };
    },
  );

  app.post<{ Body: { codes?: unknown } }>(
    '/api/admin/language-resources/publish-all',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const raw = request.body?.codes;
      const codes = Array.isArray(raw)
        ? raw.filter((code): code is string => typeof code === 'string' && code.trim() !== '')
        : undefined;
      try {
        const published = await publishAll(codes);
        return { ok: true, codes: published };
      } catch (err) {
        request.log.error(err);
        return reply.code(502).send({ error: 'publish_failed' });
      }
    },
  );
}
