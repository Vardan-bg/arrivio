import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { aiConfigured } from '../lib/ai';
import {
  AI_ENTITY_PURPOSE,
  checkAiQuota,
  enqueueAiJob,
  getAiJob,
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
  type AiOrigin,
  type EntityContent,
  type EntityKind,
  type TranslationDb,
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
  db: TranslationDb,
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
  await db`update ${db(entityTable(kind))} set latitude = ${nextLat}, longitude = ${nextLng} where id = ${id}`;
  return true;
}

/**
 * Save one locale. The default locale writes the canonical columns; any other
 * locale upserts a `*_translations` row. A save whose content is identical to
 * the stored content is a no-op (no `updated_at` bump, no manual marker) —
 * unless it carries an AI origin, which is stamped even for identical text
 * (the user is confirming AI output; see `saveManualTranslation`).
 */
async function saveTranslation(
  kind: EntityKind,
  id: string,
  locale: string,
  body: TranslationBody,
  userId: string,
  opts: { db?: TranslationDb; aiOrigin?: AiOrigin | null } = {},
): Promise<{ error: 'not_found' } | { ok: true; changed: boolean }> {
  const db = opts.db ?? sql;
  const canonical = await loadCanonical(kind, id, db);
  if (!canonical) return { error: 'not_found' };
  let changed = false;
  if (locale === canonical.defaultLocale) {
    const merged = mergeBody(canonical.content, body);
    if (contentHash(merged) !== contentHash(canonical.content)) {
      await db`
        update ${db(entityTable(kind))} set
          name = ${merged.name}, description = ${merged.description}, address = ${merged.address},
          city = ${merged.city}, state_region = ${merged.state_region}, postcode = ${merged.postcode},
          country = ${merged.country}, country_code = ${merged.country_code},
          updated_at = now()
        where id = ${id}`;
      changed = true;
    }
  } else {
    const existing = await loadTranslationRow(kind, id, locale, db);
    const base = existing ? normalizeContent(existing) : emptyContent();
    const merged = mergeBody(base, body);
    const result = await saveManualTranslation(kind, id, locale, merged, userId, existing, {
      db,
      aiOrigin: opts.aiOrigin ?? null,
    });
    changed = result.changed;
  }
  const coordsChanged = await updateCoordinates(kind, id, body, canonical, db);
  return { ok: true, changed: changed || coordsChanged };
}

type AiRequestBody = {
  locales?: unknown;
  overwrite?: unknown;
  useAi?: unknown;
  draftOnly?: unknown;
  source?: unknown;
};

/**
 * Validate + enqueue an entity translation job for the (entity, locales).
 * `useAi` true (default) is the "AI translate" path: the AI chain runs first,
 * with the dedicated text APIs as the fallback, and the weekly quota meters it.
 * `useAi: false` is the create-time path: dedicated text APIs only, no AI
 * tokens, unmetered — and refused up-front when no text API is configured.
 * `draftOnly` (the editor) sends the current source snapshot and gets the
 * generated fields back in the job result; nothing is persisted.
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
  const draftOnly = body?.draftOnly === true;
  if (draftOnly && (!body?.source || typeof body.source !== 'object' || Array.isArray(body.source))) {
    return { error: 'source_required', status: 400 };
  }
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
    input: {
      entity: kind,
      id,
      locales,
      overwrite: body?.overwrite === true,
      useAi,
      ...(draftOnly ? { draftOnly: true, source: body?.source } : {}),
    },
  });
  return { jobId: job.id };
}

/**
 * Resolve the AI origin a Save wants to attach to one locale: the draft-only
 * job whose generated text the editor is confirming. Null when the job is
 * unknown, not this user's, not finished, or not for this entity + locale.
 */
async function loadAiOrigin(
  userId: string,
  kind: EntityKind,
  id: string,
  locale: string,
  jobId: string,
): Promise<AiOrigin | null> {
  const job = await getAiJob(jobId);
  if (!job) return null;
  if (job.purpose !== AI_ENTITY_PURPOSE || job.user_id !== userId || job.status !== 'done') {
    return null;
  }
  const input = (job.input ?? {}) as {
    entity?: unknown;
    id?: unknown;
    locales?: unknown;
    draftOnly?: unknown;
  };
  if (input.entity !== kind || input.id !== id || input.draftOnly !== true) return null;
  if (!parseLocaleList(input.locales).includes(locale)) return null;
  const result = (job.result ?? {}) as {
    translations?: Record<string, { contentHash?: unknown } | undefined>;
  };
  const generated = result.translations?.[locale];
  if (!generated || typeof generated.contentHash !== 'string' || !generated.contentHash) {
    return null;
  }
  return {
    contentHash: generated.contentHash,
    model: job.model ? (job.provider ? `${job.provider}:${job.model}` : job.model) : null,
    translatedAt: job.finished_at,
  };
}

type BatchEntry = TranslationBody & { locale?: unknown; aiJobId?: unknown };
type BatchBody = { translations?: unknown };

/**
 * Atomic multi-locale save (the editor's Save): every entry is validated first
 * (shape, known locale, AI-origin job), then all writes run in one transaction
 * — either the whole batch lands or nothing does, so a failure keeps the
 * client's drafts authoritative for a retry.
 */
async function saveTranslationBatch(
  kind: EntityKind,
  id: string,
  body: BatchBody | undefined,
  userId: string,
): Promise<
  { ok: true; changed: boolean } | { error: string; status: 400 | 404 | 409 }
> {
  const rawEntries = Array.isArray(body?.translations) ? (body.translations as BatchEntry[]) : [];
  if (rawEntries.length === 0) return { error: 'translations_required', status: 400 };
  const seen = new Set<string>();
  const entries: { locale: string; content: TranslationBody; aiOrigin: AiOrigin | null }[] = [];
  for (const raw of rawEntries) {
    if (!raw || typeof raw !== 'object') return { error: 'invalid_entry', status: 400 };
    const locale = typeof raw.locale === 'string' ? raw.locale.trim() : '';
    if (!locale || seen.has(locale)) return { error: 'invalid_locale', status: 400 };
    seen.add(locale);
    let aiOrigin: AiOrigin | null = null;
    if (typeof raw.aiJobId === 'string' && raw.aiJobId) {
      aiOrigin = await loadAiOrigin(userId, kind, id, locale, raw.aiJobId);
      if (!aiOrigin) return { error: 'invalid_ai_job', status: 400 };
    }
    entries.push({ locale, content: raw, aiOrigin });
  }
  const known = await sql<{ code: string }[]>`
    select code from languages where code in ${sql(entries.map((entry) => entry.locale))}`;
  if (known.length !== entries.length) return { error: 'unknown_locale', status: 400 };
  if (!(await loadCanonical(kind, id))) return { error: 'not_found', status: 404 };

  const changed = await sql.begin(async (tx) => {
    let any = false;
    for (const entry of entries) {
      const saved = await saveTranslation(kind, id, entry.locale, entry.content, userId, {
        db: tx,
        aiOrigin: entry.aiOrigin,
      });
      // The entity was checked above; a vanishing row here warrants a rollback.
      if ('error' in saved) throw new Error('not_found');
      any = any || saved.changed;
    }
    return any;
  });
  return { ok: true, changed };
}

/**
 * Entity translations. Ownership is enforced here (the backend bypasses RLS).
 * GET returns each row with its AI/manual origin; PUT saves one locale, the
 * batch endpoint saves many atomically (the editor's Save); POST .../ai
 * enqueues a translation job — apply mode (create-time) or draft-only (editor).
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

  app.post<{ Params: { id: string }; Body: BatchBody }>(
    '/api/orgs/:id/translations/batch',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id } = request.params;
      if (!(await canEditOrg(id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const result = await saveTranslationBatch('org', id, request.body, request.userId);
      if ('error' in result) return reply.code(result.status).send({ error: result.error });
      return { ok: true, changed: result.changed };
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

  app.post<{ Params: { id: string }; Body: BatchBody }>(
    '/api/queues/:id/translations/batch',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id } = request.params;
      if (!(await canEditQueue(id, request.userId))) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const result = await saveTranslationBatch('queue', id, request.body, request.userId);
      if ('error' in result) return reply.code(result.status).send({ error: result.error });
      return { ok: true, changed: result.changed };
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
