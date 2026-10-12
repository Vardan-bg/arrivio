import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { aiConfigured } from '../lib/ai';
import {
  AI_ENTITY_PURPOSE,
  checkAiQuota,
  enqueueAiJob,
  MAX_LOCALES_PER_JOB,
  parseLocaleList,
} from '../lib/aiJobs';
import { getOrgRole, isAdmin } from '../lib/orgs';
import { getStaffRole } from '../lib/tickets';
import { resolveTextTranslators } from '../lib/textTranslate';
import {
  contentHash,
  emptyContent,
  entityTable,
  loadCanonical,
  loadTranslationRow,
  normalizeContent,
  saveManualTranslation,
  translationBundle,
  TRANSLATION_FIELDS,
  type EntityContent,
  type EntityKind,
} from '../lib/translations';

type TranslationBody = {
  name?: string;
  description?: string;
  address?: string;
  city?: string;
  state_region?: string;
  postcode?: string;
  country?: string;
  country_code?: string;
  latitude?: number | null;
  longitude?: number | null;
};

async function canEditOrg(orgId: string, userId: string): Promise<boolean> {
  return (await getOrgRole(orgId, userId)) === 'owner' || (await isAdmin(userId));
}

async function canEditQueue(queueId: string, userId: string): Promise<boolean> {
  return (await getStaffRole(queueId, userId)) === 'owner' || (await isAdmin(userId));
}

/** Merge a request body over a base (absent fields keep the stored value). */
function mergeBody(base: EntityContent, body: TranslationBody): EntityContent {
  const merged = { ...base };
  for (const field of TRANSLATION_FIELDS) {
    const value = body[field];
    if (typeof value === 'string') merged[field] = value;
  }
  return merged;
}

/** Coordinates are physical, so they always land on the canonical row. */
async function updateCoordinates(
  kind: EntityKind,
  id: string,
  body: TranslationBody,
  current: { latitude: number | null; longitude: number | null },
): Promise<boolean> {
  const nextLat =
    'latitude' in body
      ? typeof body.latitude === 'number'
        ? body.latitude
        : null
      : current.latitude;
  const nextLng =
    'longitude' in body
      ? typeof body.longitude === 'number'
        ? body.longitude
        : null
      : current.longitude;
  if (nextLat === current.latitude && nextLng === current.longitude) return false;
  await sql`update ${sql(entityTable(kind))} set latitude = ${nextLat}, longitude = ${nextLng} where id = ${id}`;
  return true;
}

/**
 * Save one locale. The default locale writes the canonical columns; any other
 * locale upserts a `*_translations` row. A save whose content is identical to
 * the stored content is a no-op (no `updated_at` bump, no manual marker).
 */
async function saveTranslation(
  kind: EntityKind,
  id: string,
  locale: string,
  body: TranslationBody,
  userId: string,
): Promise<{ error: 'not_found' } | { ok: true; changed: boolean }> {
  const canonical = await loadCanonical(kind, id);
  if (!canonical) return { error: 'not_found' };
  let changed = false;
  if (locale === canonical.defaultLocale) {
    const merged = mergeBody(canonical.content, body);
    if (contentHash(merged) !== contentHash(canonical.content)) {
      await sql`
        update ${sql(entityTable(kind))} set
          name = ${merged.name}, description = ${merged.description}, address = ${merged.address},
          city = ${merged.city}, state_region = ${merged.state_region}, postcode = ${merged.postcode},
          country = ${merged.country}, country_code = ${merged.country_code},
          updated_at = now()
        where id = ${id}`;
      changed = true;
    }
  } else {
    const existing = await loadTranslationRow(kind, id, locale);
    const base = existing ? normalizeContent(existing) : emptyContent();
    const merged = mergeBody(base, body);
    const result = await saveManualTranslation(kind, id, locale, merged, userId, existing);
    changed = result.changed;
  }
  const coordsChanged = await updateCoordinates(kind, id, body, canonical);
  return { ok: true, changed: changed || coordsChanged };
}

type AiRequestBody = { locales?: unknown; overwrite?: unknown; useAi?: unknown };

/**
 * Validate + enqueue an entity translation job for the (entity, locales).
 * `useAi` true (default) is the "AI translate" path: the AI chain runs first,
 * with the dedicated text APIs as the fallback, and the weekly quota meters it.
 * `useAi: false` is the create-time path: dedicated text APIs only, no AI
 * tokens, unmetered — and refused up-front when no text API is configured.
 */
async function requestAiTranslation(
  kind: EntityKind,
  id: string,
  userId: string,
  body: AiRequestBody | undefined,
): Promise<
  | { jobId: string }
  | { error: string; status: 400 | 404 | 409 | 429 | 503; retryAt?: string | null }
> {
  const locales = parseLocaleList(body?.locales);
  if (locales.length === 0) return { error: 'locales_required', status: 400 };
  if (locales.length > MAX_LOCALES_PER_JOB) return { error: 'too_many_locales', status: 400 };
  const known = await sql<{ code: string }[]>`
    select code from languages where code in ${sql(locales)}`;
  if (known.length !== locales.length) return { error: 'unknown_locale', status: 400 };
  if (!(await loadCanonical(kind, id))) return { error: 'not_found', status: 404 };
  const useAi = body?.useAi !== false;
  if (useAi) {
    if (!aiConfigured()) return { error: 'ai_not_configured', status: 503 };
    const quota = await checkAiQuota(userId, AI_ENTITY_PURPOSE);
    if (!quota.allowed) return { error: 'translate_limit', status: 429, retryAt: quota.retryAt };
  } else if (resolveTextTranslators().length === 0) {
    return { error: 'text_translate_not_configured', status: 409 };
  }
  const job = await enqueueAiJob({
    userId,
    purpose: AI_ENTITY_PURPOSE,
    input: { entity: kind, id, locales, overwrite: body?.overwrite === true, useAi },
  });
  return { jobId: job.id };
}

/**
 * Entity translations. Ownership is enforced here (the backend bypasses RLS).
 * GET returns each row with its AI/manual lifecycle status; PUT is the manual
 * save; POST .../ai enqueues an AI translation job.
 */
export async function translationRoutes(app: FastifyInstance) {
  // ---- organizations ----
  app.get<{ Params: { id: string } }>(
    '/api/orgs/:id/translations',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id } = request.params;
      if (!(await canEditOrg(id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const bundle = await translationBundle('org', id);
      if (!bundle) return reply.code(404).send({ error: 'not_found' });
      return bundle;
    },
  );

  app.put<{ Params: { id: string; locale: string }; Body: TranslationBody }>(
    '/api/orgs/:id/translations/:locale',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id, locale } = request.params;
      if (!(await canEditOrg(id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const result = await saveTranslation('org', id, locale, request.body ?? {}, request.userId);
      if ('error' in result) return reply.code(404).send({ error: 'not_found' });
      return result;
    },
  );

  app.post<{ Params: { id: string }; Body: AiRequestBody }>(
    '/api/orgs/:id/translations/ai',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id } = request.params;
      if (!(await canEditOrg(id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const result = await requestAiTranslation('org', id, request.userId, request.body);
      if ('error' in result) {
        return reply
          .code(result.status)
          .send({ error: result.error, ...(result.retryAt ? { retryAt: result.retryAt } : {}) });
      }
      return { jobId: result.jobId };
    },
  );

  // ---- queues ----
  app.get<{ Params: { id: string } }>(
    '/api/queues/:id/translations',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id } = request.params;
      if (!(await canEditQueue(id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const bundle = await translationBundle('queue', id);
      if (!bundle) return reply.code(404).send({ error: 'not_found' });
      return bundle;
    },
  );

  app.put<{ Params: { id: string; locale: string }; Body: TranslationBody }>(
    '/api/queues/:id/translations/:locale',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id, locale } = request.params;
      if (!(await canEditQueue(id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const result = await saveTranslation('queue', id, locale, request.body ?? {}, request.userId);
      if ('error' in result) return reply.code(404).send({ error: 'not_found' });
      return result;
    },
  );

  app.post<{ Params: { id: string }; Body: AiRequestBody }>(
    '/api/queues/:id/translations/ai',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id } = request.params;
      if (!(await canEditQueue(id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const result = await requestAiTranslation('queue', id, request.userId, request.body);
      if ('error' in result) {
        return reply
          .code(result.status)
          .send({ error: result.error, ...(result.retryAt ? { retryAt: result.retryAt } : {}) });
      }
      return { jobId: result.jobId };
    },
  );
}
