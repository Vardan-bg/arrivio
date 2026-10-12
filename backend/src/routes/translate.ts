import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { aiConfigured } from '../lib/ai';
import {
  AI_LOCALES_PURPOSE,
  enqueueAiJob,
  MAX_LOCALES_PER_JOB,
  parseLocaleList,
} from '../lib/aiJobs';
import { isAdmin } from '../lib/orgs';
import { resolveTextTranslators } from '../lib/textTranslate';

/**
 * Admin-only: translate the English UI locale file into the selected languages.
 * The work runs on the shared AI job queue; the response carries the job id and
 * the admin screen polls `GET /api/ai/jobs/:id` for progress. The worker saves
 * every finished locale as a PG draft (`language_resources`) before marking the
 * job done — a closed or refreshed admin screen loses nothing; publishing the
 * drafts stays a separate explicit step.
 * `useAi: true` (the "Use AI" checkbox on, the default) translates with the AI
 * chain first and falls back to the dedicated text-translation APIs; `false`
 * pins the job to the text APIs (no AI tokens) and is refused when none is
 * configured. A job is refused only when neither path can serve it.
 */
export async function translateRoutes(app: FastifyInstance) {
  app.post<{ Body: { locales?: unknown; useAi?: unknown } }>(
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
      const hasText = resolveTextTranslators().length > 0;
      if (!hasText) {
        // An AI-first job can still run without text APIs; without AI either
        // (or a text-only job with no text APIs) there is no path to serve it.
        if (!useAi) return reply.code(409).send({ error: 'text_translate_not_configured' });
        if (!aiConfigured()) return reply.code(503).send({ error: 'ai_not_configured' });
      }
      const job = await enqueueAiJob({
        userId: request.userId,
        purpose: AI_LOCALES_PURPOSE,
        input: { locales, useAi },
      });
      return { jobId: job.id };
    },
  );
}
