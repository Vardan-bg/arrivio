import type { FastifyInstance } from 'fastify';

import {
  AI_LOCALES_PURPOSE,
  getLatestLocaleJob,
  canTranslateEntity,
  getAiJob,
  getLatestEntityJob,
  parseLocaleList,
  type AiJob,
} from '../lib/aiJobs';
import { sql } from '../db';
import { isAdmin } from '../lib/orgs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Client-facing job shape: the raw input stays backend-only; the locale
 *  count is derived so a status banner can say "for N languages". */
function clientJob(job: AiJob, summary = false) {
  const result = job.result as { files?: Record<string, unknown> } | null;
  const input = (job.input ?? {}) as { locales?: unknown };
  return {
    id: job.id,
    purpose: job.purpose,
    status: job.status,
    result:
      summary && result?.files
        ? {
            ...result,
            files: Object.fromEntries(Object.keys(result.files).map((code) => [code, true])),
          }
        : job.result,
    error: job.error,
    provider: job.provider,
    model: job.model,
    attempts: job.attempts,
    maxAttempts: job.max_attempts,
    /** Target language count, so a status banner can say "for N languages". */
    locales: parseLocaleList(input.locales).length,
    createdAt: job.created_at,
    startedAt: job.started_at,
    finishedAt: job.finished_at,
  };
}

/**
 * AI job status. Jobs are the shared primitive of the AI layer (translation
 * today, chat and more later); the requester polls until the job is done.
 */
export async function aiJobRoutes(app: FastifyInstance) {
  app.post<{ Params: { id: string } }>(
    '/api/ai/jobs/:id/stop',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!UUID_RE.test(request.params.id)) return reply.code(404).send({ error: 'not_found' });
      const job = await getAiJob(request.params.id);
      if (!job || job.purpose !== AI_LOCALES_PURPOSE)
        return reply.code(404).send({ error: 'not_found' });
      if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
      await sql`update ai_jobs set input = jsonb_set(input, '{cancelRequested}', 'true'::jsonb),
        status = case when status = 'queued' then 'failed' else status end,
        error = 'cancelled by user'
        where id = ${job.id} and status in ('queued', 'running')`;
      return { ok: true };
    },
  );
  /** Newest entity-translation job for an org/queue (the "generating" marker). */
  app.get<{ Querystring: { entity?: string; id?: string; purpose?: string } }>(
    '/api/ai/jobs',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (request.query.purpose === AI_LOCALES_PURPOSE) {
        if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
        const job = await getLatestLocaleJob();
        return { job: job ? clientJob(job, true) : null };
      }
      const { entity, id } = request.query;
      if ((entity !== 'org' && entity !== 'queue') || typeof id !== 'string' || !UUID_RE.test(id)) {
        return reply.code(400).send({ error: 'invalid_query' });
      }
      // Same gate as requesting a translation: only the entity's owner (or an
      // admin) may observe its jobs.
      if (!(await canTranslateEntity(entity, id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const job = await getLatestEntityJob(entity, id);
      return { job: job ? clientJob(job) : null };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/ai/jobs/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id } = request.params;
      if (!UUID_RE.test(id)) return reply.code(404).send({ error: 'not_found' });
      const job = await getAiJob(id);
      if (!job) return reply.code(404).send({ error: 'not_found' });
      if (job.user_id !== request.userId && !(await isAdmin(request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      return { job: clientJob(job) };
    },
  );
}
