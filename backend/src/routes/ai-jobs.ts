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
 *  count is derived (from input or the slim input_locales slice) so a status
 *  banner can say "for N languages". Payload compaction — file contents to
 *  locale keys and per-key failure records to a {total, categories} summary —
 *  applies to queued/running jobs, and to the list endpoint (`summary`) for
 *  finished jobs too; `?details=1` disables it. A running job's multi-MB
 *  payloads were metered as database egress (~7 GB/day, Nov 2026); the admin
 *  UI requests details only while its diagnostics panel is open. */
function clientJob(job: AiJob, summary = false, details = false) {
  const result = job.result as {
    files?: Record<string, unknown>;
    progress?: { failures?: unknown };
  } | null;
  const running = !details && (job.status === 'queued' || job.status === 'running');
  let clientResult = job.result;
  if (result && !details && (summary || running)) {
    const compact: Record<string, unknown> = { ...result };
    // File contents are polled only while the job runs; finished jobs may be
    // read in full (tests/diagnostics) but a running job's multi-MB payloads
    // were metered as database egress (~7 GB/day, Nov 2026).
    if (result.files) {
      compact.files = Object.fromEntries(Object.keys(result.files).map((code) => [code, true]));
    }
    // The failure map is nested per locale ({locale: {key: failure}}); tally
    // categories across both levels and drop the per-key records.
    const failures = (
      result.progress as { failures?: Record<string, unknown> } | undefined
    )?.failures;
    if (failures && typeof failures === 'object') {
      const categories: Record<string, number> = {};
      let total = 0;
      const tally = (entries: Record<string, unknown>) => {
        for (const value of Object.values(entries)) {
          if (!value || typeof value !== 'object') continue;
          if ('category' in value) {
            total += 1;
            const category = (value as { category?: string }).category ?? 'unknown';
            categories[category] = (categories[category] ?? 0) + 1;
          } else {
            tally(value as Record<string, unknown>);
          }
        }
      };
      tally(failures);
      compact.progress = {
        ...result.progress,
        failures: { total, categories },
      };
    }
    clientResult = compact;
  }
  const input = (job.input ?? {}) as { locales?: unknown };
  // Slim rows carry only input->'locales' as input_locales; full rows have input.
  const slimLocales = (job as { input_locales?: unknown }).input_locales;
  return {
    id: job.id,
    purpose: job.purpose,
    status: job.status,
    result: clientResult,
    error: job.error,
    provider: job.provider,
    model: job.model,
    attempts: job.attempts,
    maxAttempts: job.max_attempts,
    /** Target language count, so a status banner can say "for N languages". */
    locales: parseLocaleList(input.locales ?? slimLocales).length,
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
  app.get<{ Querystring: { entity?: string; id?: string; purpose?: string; details?: string } }>(
    '/api/ai/jobs',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (request.query.purpose === AI_LOCALES_PURPOSE) {
        if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
        const job = await getLatestLocaleJob();
        // Heavy progress data only on explicit request (open diagnostics).
        return { job: job ? clientJob(job, true, request.query.details === '1') : null };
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

  app.get<{ Params: { id: string }; Querystring: { details?: string } }>(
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
      return { job: clientJob(job, false, request.query.details === '1') };
    },
  );
}
