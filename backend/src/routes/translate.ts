import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { aiConfigured } from '../lib/ai';
import {
  enqueueLocaleJob,
  MAX_LOCALES_PER_JOB,
  parseLocaleList,
  requestLocaleJobStop,
} from '../lib/aiJobs';
import { isAdmin } from '../lib/orgs';
import { resolveTextTranslators } from '../lib/textTranslate';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Admin-only: translate the English UI locale file into the selected languages.
 * The work runs on the shared AI job queue; the response carries the job id and
 * the admin screen polls `GET /api/ai/jobs/:id` for progress. The worker saves
 * every finished locale as a PG draft (`language_resources`) before marking the
 * job done — a closed or refreshed admin screen loses nothing; publishing the
 * drafts stays a separate explicit step.
 * `useAi: true` tries AI providers and bounded repairs first; text APIs are a
 * last resort only for strings still failing. False uses only text APIs.
 */
export async function translateRoutes(app: FastifyInstance) {
  app.post<{ Body: { locales?: unknown; useAi?: unknown; force?: unknown } }>(
    '/api/admin/translate-locales',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const locales = parseLocaleList(request.body?.locales);
      if (locales.length === 0) {
        return reply.code(400).send({ error: 'locales_required' });
      }
      if (locales.length > MAX_LOCALES_PER_JOB) {
        return reply.code(400).send({ error: 'too_many_locales' });
      }
      const known = await sql<{ code: string }[]>`
        select code from languages where code in ${sql(locales)}`;
      if (known.length !== locales.length) {
        return reply.code(400).send({ error: 'unknown_locale' });
      }
      const useAi = request.body?.useAi !== false;
      const force = request.body?.force === true;
      const hasText = resolveTextTranslators().length > 0;
      if (useAi && !aiConfigured()) return reply.code(503).send({ error: 'ai_not_configured' });
      if (!useAi && !hasText)
        return reply.code(409).send({ error: 'text_translate_not_configured' });
      const job = await enqueueLocaleJob(request.userId, { locales, useAi, force });
      return { jobId: job.id };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/admin/translate-locales/:id/stop',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      if (!UUID_RE.test(request.params.id)) {
        return reply.code(404).send({ error: 'not_found' });
      }
      return { stopped: await requestLocaleJobStop(request.params.id) };
    },
  );
}
