import type { FastifyBaseLogger } from 'fastify';

import { config } from '../config';
import { sql } from '../db';
import { aiChat } from './ai';
import {
  LocaleTranslationCancelled,
  translateLocaleFile,
  type LocaleCheckpoint,
  type LocaleChunkProgress,
  type LocaleTranslator,
} from './locale-translation';
import { saveLanguageResource } from './locales';
import { getOrgRole, isAdmin } from './orgs';
import { getStaffRole } from './tickets';
import { loadLocaleTranslationCache, saveLocaleTranslationCache } from './translationCache';
import { translateTexts } from './textTranslate';
import { readEnglishLocale, type LocaleJson } from './translate';
import {
  applyAiTranslation,
  contentFromAi,
  contentHash,
  loadCanonical,
  normalizeContent,
  TRANSLATION_FIELDS,
  UNTRANSLATED_FIELDS,
  type CanonicalData,
  type EntityContent,
  type EntityKind,
  type TranslationField,
} from './translations';

/**
 * Shared AI job queue. Routes enqueue, the worker claims serially (never more
 * than one AI request in flight, so free tiers don't stack), retries with the
 * provider fallback inside `aiChat`, and records provider/model/usage.
 */

export const AI_ENTITY_PURPOSE = 'translate.entity';
export const AI_LOCALES_PURPOSE = 'translate.locales';
/** Covers the full seeded language list (39) so "select all" works. */
export const MAX_LOCALES_PER_JOB = 50;

/** Entity fields sent to the text-translation APIs; code-like fields
 *  (see UNTRANSLATED_FIELDS) are carried over from the canonical source. */
const ENTITY_TEXT_FIELDS = TRANSLATION_FIELDS.filter(
  (field) => !UNTRANSLATED_FIELDS.includes(field),
);

type AiJobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export type AiJob = {
  id: string;
  user_id: string;
  purpose: string;
  /** Worker isolation scope (see config.jobScope); only matching workers run it. */
  scope: string;
  status: AiJobStatus;
  input: unknown;
  result: unknown;
  error: string | null;
  provider: string | null;
  model: string | null;
  usage: unknown;
  attempts: number;
  max_attempts: number;
  /** Set by the admin Stop button; the worker cancels at the next chunk boundary. */
  cancel_requested: boolean;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
};

export type AiQuota = { allowed: boolean; used: number; limit: number; retryAt: string | null };

/** Rolling window of the weekly quota (`retryAt` math; the SQL mirrors it). */
const QUOTA_WINDOW_DAYS = 7;
/** Jobs handled per scheduler pass before yielding (bounded work per tick). */
const MAX_JOBS_PER_PASS = 10;
/** A 'running' row older than this was left by a crash and is requeued. */
const STALE_RUNNING_MINUTES = 30;

/** Unique, trimmed, non-empty string entries of a request's locale list. */
export function parseLocaleList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw
        .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
        .map((value) => value.trim()),
    ),
  ];
}

/** JSON with sorted object keys, for comparing JSONB source snapshots. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Weekly AI-translation quota per account. Only the entity purpose is metered;
 * enforcement is off outside production (dev/test = no restrictions) and
 * `AI_ENTITY_TRANSLATE_WEEKLY_LIMIT=0` disables it entirely. Failed jobs do
 * not consume quota.
 */
export async function checkAiQuota(userId: string, purpose: string): Promise<AiQuota> {
  const limit = config.ai.limits.entityTranslatePerWeek;
  if (purpose !== AI_ENTITY_PURPOSE || !config.ai.limits.enforce || limit <= 0) {
    return { allowed: true, used: 0, limit, retryAt: null };
  }
  const [row] = await sql<{ used: number; oldest: Date | null }[]>`
    select count(*)::int as used, min(created_at) as oldest
    from ai_jobs
    where user_id = ${userId} and purpose = ${purpose} and status <> 'failed'
      and created_at > now() - ${QUOTA_WINDOW_DAYS} * interval '1 day'`;
  const used = row?.used ?? 0;
  if (used < limit || !row?.oldest) {
    return { allowed: used < limit, used, limit, retryAt: null };
  }
  const retryAt = new Date(row.oldest.getTime() + QUOTA_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  return { allowed: false, used, limit, retryAt: retryAt.toISOString() };
}

/** Insert a queued job in this worker's scope and wake the scheduler. */
export async function enqueueAiJob(input: {
  userId: string;
  purpose: string;
  input: unknown;
}): Promise<AiJob> {
  const [job] = await sql<AiJob[]>`
    insert into ai_jobs (user_id, purpose, scope, input)
    values (${input.userId}, ${input.purpose}, ${config.jobScope}, ${sql.json(input.input as never)})
    returning *`;
  try {
    await sql`select pg_notify('arrivio_ai_job', ${config.jobScope})`;
  } catch {
    // The interval safety net picks the job up even if the notify fails.
  }
  return job;
}

export type LocaleJobInput = {
  locales: unknown;
  useAi?: unknown;
  force?: unknown;
};

/** Locale drafts are global: serialize requests across admins and tabs. */
export async function enqueueLocaleJob(userId: string, input: LocaleJobInput): Promise<AiJob> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('arrivio:translate.locales'), hashtext(${config.jobScope}))`;
    // Without "Ignore cache", reuse the newest stopped/failed job for the same
    // locale set and source snapshot: its checkpoint, completed locales and
    // deferred chunks are the most precise cache. With "Ignore cache" we skip
    // all of that and insert a fresh job that starts the selected locales from
    // zero (the per-string translation cache is bypassed by `forceCache`).
    if (input.force !== true) {
      const stopped = await tx<AiJob[]>`select * from ai_jobs
        where purpose = ${AI_LOCALES_PURPOSE} and scope = ${config.jobScope}
          and status in ('cancelled', 'failed')
        order by created_at desc limit 20`;
      const requested = new Set(parseLocaleList(input.locales));
      const currentSource = stableStringify(readEnglishLocale());
      const match = stopped.find((job) => {
        const previous = (job.input ?? {}) as {
          locales?: unknown;
          localeCheckpoint?: { source?: unknown };
        };
        const codes = parseLocaleList(previous.locales);
        return (
          codes.length === requested.size &&
          codes.every((code) => requested.has(code)) &&
          previous.localeCheckpoint?.source !== undefined &&
          stableStringify(previous.localeCheckpoint.source) === currentSource
        );
      });
      if (match) {
        const nextInput = {
          ...(match.input as Record<string, unknown>),
          useAi: input.useAi !== false,
          force: false,
        };
        const [job] = await tx<AiJob[]>`
          update ai_jobs set status = 'queued', input = ${sql.json(nextInput as never)},
            attempts = 0, started_at = null, finished_at = null,
            error = null, cancel_requested = false
          where id = ${match.id} returning *`;
        await tx`select pg_notify('arrivio_ai_job', ${config.jobScope})`;
        return job;
      }
    }
    const [active] = await tx<AiJob[]>`select * from ai_jobs
      where purpose = ${AI_LOCALES_PURPOSE} and scope = ${config.jobScope}
      and status in ('queued', 'running') order by created_at desc limit 1`;
    if (active) return active;
    const [job] = await tx<AiJob[]>`insert into ai_jobs (user_id, purpose, scope, input)
      values (${userId}, ${AI_LOCALES_PURPOSE}, ${config.jobScope}, ${sql.json(input as never)}) returning *`;
    await tx`select pg_notify('arrivio_ai_job', ${config.jobScope})`;
    return job;
  });
}

export async function getLatestLocaleJob(): Promise<AiJob | null> {
  const [job] = await sql<AiJob[]>`select * from ai_jobs
    where purpose = ${AI_LOCALES_PURPOSE} and scope = ${config.jobScope}
    order by (status in ('queued', 'running')) desc, created_at desc limit 1`;
  return job ?? null;
}

/** One job by id; callers are responsible for the access check. */
export async function getAiJob(id: string): Promise<AiJob | null> {
  const [job] = await sql<AiJob[]>`select * from ai_jobs where id = ${id}`;
  return job ?? null;
}

/** Admin Stop: set the flag; the worker cancels at the next chunk boundary. */
export async function requestLocaleJobStop(id: string): Promise<boolean> {
  const rows = await sql`
    update ai_jobs set cancel_requested = true
    where id = ${id} and purpose = ${AI_LOCALES_PURPOSE}
      and status in ('queued', 'running')
    returning id`;
  return rows.length > 0;
}

async function isCancelRequested(id: string): Promise<boolean> {
  const [row] = await sql<{ cancel_requested: boolean }[]>`
    select cancel_requested from ai_jobs where id = ${id}`;
  return row?.cancel_requested === true;
}

/** Atomically claim the oldest queued job of this scope (skip locked). */
async function claimNextJob(): Promise<AiJob | null> {
  const [job] = await sql<AiJob[]>`
    update ai_jobs set status = 'running', started_at = now(), attempts = attempts + 1
    where id = (
      select id from ai_jobs
      where status = 'queued' and scope = ${config.jobScope}
      order by created_at asc
      for update skip locked
      limit 1
    )
    returning *`;
  return job ?? null;
}

type JobOutcome = {
  result: Record<string, unknown>;
  provider: string | null;
  model: string | null;
  usage: unknown;
};

/** `code → English name` from the languages registry, for the AI prompt. */
async function languageNames(codes: string[]): Promise<Map<string, string>> {
  if (codes.length === 0) return new Map();
  const rows = await sql<{ code: string; english_name: string }[]>`
    select code, english_name from languages where code in ${sql(codes)}`;
  return new Map(rows.map((row) => [row.code, row.english_name]));
}

/**
 * Translate the English locale file into every requested locale. Partial-safe:
 * finished locales are saved as PG drafts and returned even when others fail
 * (reported in `result.errors`), with one retry pass over the failures.
 */
async function handleTranslateLocales(job: AiJob, log?: FastifyBaseLogger): Promise<JobOutcome> {
  const input = (job.input ?? {}) as { locales?: unknown; useAi?: unknown; force?: unknown };
  const useAi = input.useAi !== false;
  const forceCache = input.force === true;
  const cache = config.ai.localeCache
    ? { load: loadLocaleTranslationCache, save: saveLocaleTranslationCache }
    : undefined;
  const locales = parseLocaleList(input.locales);
  if (locales.length === 0) throw new Error('locales_required');
  if (locales.length > MAX_LOCALES_PER_JOB) throw new Error('too_many_locales');
  const stored = input as typeof input & {
    localeCheckpoint?: { source: LocaleJson; locales: Record<string, LocaleCheckpoint> };
  };
  const privateState = stored.localeCheckpoint ?? { source: readEnglishLocale(), locales: {} };
  const source = privateState.source;
  const names = await languageNames(locales);
  const files: Record<string, unknown> = {};
  const previousProgress = (job.result as { progress?: { errors?: Record<string, string> } } | null)
    ?.progress;
  const errors: Record<string, string> = { ...previousProgress?.errors };
  // Holder object: TS cannot track closure assignments on a plain `let`.
  const last: {
    meta: { provider: string | null; model: string | null; usage: unknown } | null;
  } = { meta: null };

  // Small checkpoints survive worker restarts without retranslating saved languages.
  const previous = job.result as { progress?: { completed?: string[] } } | null;
  const completed = parseLocaleList(previous?.progress?.completed).filter((code) =>
    locales.includes(code),
  );
  if (completed.length) {
    const drafts = await sql<
      { code: string; data: unknown }[]
    >`select code, data from language_resources where code in ${sql(completed)}`;
    for (const draft of drafts) files[draft.code] = draft.data;
  }
  let chunkProgress: LocaleChunkProgress | null = null;
  let lastTranslator =
    (job.result as { progress?: { lastTranslator?: LocaleTranslator } } | null)?.progress
      ?.lastTranslator ?? null;
  const checkpoint = async (currentLocale: string | null) => {
    if (chunkProgress?.lastTranslator) lastTranslator = chunkProgress.lastTranslator;
    const result = {
      progress: {
        completed: Object.keys(files),
        errors,
        currentLocale,
        total: locales.length,
        ...chunkProgress,
        lastTranslator,
        currentTranslator: currentLocale ? (chunkProgress?.currentTranslator ?? null) : null,
      },
    };
    await sql`update ai_jobs set result = ${sql.json(result)},
      input = jsonb_set(input, '{localeCheckpoint}', ${sql.json(privateState as never)})
      where id = ${job.id}`;
  };
  const translateOne = async (locale: string) => {
    chunkProgress = null;
    await checkpoint(locale);
    try {
      const localeCheckpoint = (privateState.locales[locale] ??= { values: {} });
      const translated = await translateLocaleFile(
        source,
        locale,
        names.get(locale) ?? locale,
        useAi,
        log,
        localeCheckpoint,
        async (progress) => {
          chunkProgress = progress;
          await checkpoint(locale);
        },
        {
          forceCache,
          cache,
          shouldStop: () => isCancelRequested(job.id),
        },
      );
      await saveLanguageResource(locale, translated.file, job.user_id);
      files[locale] = translated.file;
      delete privateState.locales[locale];
      last.meta = translated;
      delete errors[locale];
    } catch (err) {
      if (err instanceof LocaleTranslationCancelled) throw err;
      errors[locale] = err instanceof Error ? err.message : String(err);
    }
    await checkpoint(null);
  };

  for (const locale of locales) {
    if (locale in files) continue;
    if (await isCancelRequested(job.id)) throw new LocaleTranslationCancelled('cancelled by user');
    await translateOne(locale);
  }

  // One retry pass over the failures: with several free tiers in the chain a
  // failure is usually a transient rate limit, and per-locale retries keep a
  // long "select all" run from dropping a language.
  const failed = Object.keys(errors);
  if (failed.length > 0 && Object.keys(files).length > 0) {
    for (const locale of failed) {
      if (await isCancelRequested(job.id))
        throw new LocaleTranslationCancelled('cancelled by user');
      await translateOne(locale);
    }
  }

  if (Object.keys(files).length === 0) {
    throw new Error(`translation failed for every locale: ${Object.values(errors).join(' | ')}`);
  }
  // Partial outcome is a success: the finished locales are publishable and the
  // failed ones are reported so the admin can retry just those.
  return {
    result: {
      files,
      progress: {
        completed: Object.keys(files),
        errors,
        currentLocale: null,
        total: locales.length,
        lastTranslator,
        currentTranslator: null,
      },
      ...(Object.keys(errors).length > 0 ? { errors } : {}),
    },
    provider: last.meta?.provider ?? null,
    model: last.meta?.model ?? null,
    usage: last.meta?.usage ?? null,
  };
}

export async function canTranslateEntity(
  kind: EntityKind,
  id: string,
  userId: string,
): Promise<boolean> {
  if (await isAdmin(userId)) return true;
  return kind === 'org'
    ? (await getOrgRole(id, userId)) === 'owner'
    : (await getStaffRole(id, userId)) === 'owner';
}

/**
 * Newest entity-translation job for one entity in this worker's scope. The
 * job row is the "being translated" marker an entity page reads on mount —
 * nothing is written to the entity itself, so the state survives a client
 * refresh while the job runs. Draft-only jobs (the editor's generation) are
 * excluded: they persist nothing, so the post-create banner must not report
 * them as generated translations.
 */
export async function getLatestEntityJob(entity: EntityKind, id: string): Promise<AiJob | null> {
  const [job] = await sql<AiJob[]>`
    select * from ai_jobs
    where purpose = ${AI_ENTITY_PURPOSE} and scope = ${config.jobScope}
      and coalesce(input ->> 'draftOnly', 'false') <> 'true'
      and input ->> 'entity' = ${entity} and input ->> 'id' = ${id}
    order by created_at desc
    limit 1`;
  return job ?? null;
}

type EntityTranslation = {
  content: EntityContent;
  provider: string;
  model: string;
  usage: unknown;
};

/**
 * One entity translation. With `useAi` the AI chain runs first and the
 * dedicated text-translation APIs (character-based free tier, no AI tokens)
 * are the fallback — the human-text fields are translated and the code fields
 * (postcode, country_code) carried over. With `useAi` false the job is pinned
 * to the text APIs: no AI tokens, at the cost of failing when they are down.
 */
async function translateEntityContent(
  content: EntityContent,
  from: string,
  locale: string,
  languageName: string,
  useAi: boolean,
  log?: FastifyBaseLogger,
): Promise<EntityTranslation> {
  const texts = ENTITY_TEXT_FIELDS.map((field) => content[field]);
  let aiFailure: string | null = null;

  if (useAi) {
    try {
      const last = await aiChat({
        purpose: AI_ENTITY_PURPOSE,
        input: { content, locale, languageName },
        log,
      });
      return {
        content: contentFromAi(last.json),
        provider: last.provider,
        model: last.model,
        usage: last.usage,
      };
    } catch (err) {
      aiFailure = err instanceof Error ? err.message : String(err);
      log?.warn(
        { purpose: AI_ENTITY_PURPOSE, locale, err: aiFailure },
        'ai failed; falling back to text translate',
      );
    }
  }

  try {
    const result = await translateTexts(texts, from, locale, log);
    if (!result) throw new Error('no text translation provider configured');
    if (result.values.length !== texts.length) {
      throw new Error(`expected ${texts.length} translations, got ${result.values.length}`);
    }
    const translated: EntityContent = { ...content };
    ENTITY_TEXT_FIELDS.forEach((field, index) => {
      translated[field] = result.values[index];
    });
    log?.info(
      { purpose: AI_ENTITY_PURPOSE, provider: result.provider, locale },
      'text translate ok',
    );
    return { content: translated, provider: result.provider, model: result.model, usage: null };
  } catch (err) {
    const textFailure = err instanceof Error ? err.message : String(err);
    if (!useAi) {
      log?.warn(
        { purpose: AI_ENTITY_PURPOSE, locale, err: textFailure },
        'text translate failed; ai disabled',
      );
      throw new Error(textFailure);
    }
    throw new Error(`ai failed: ${aiFailure}; text translate failed: ${textFailure}`);
  }
}

/**
 * Translate one entity (org/queue) into every requested locale. Two modes:
 *  - apply (create-time): translate the stored canonical content and write
 *    each locale's row directly.
 *  - `draftOnly` (the editor): translate the client-provided source snapshot
 *    (unsaved canonical edits included) and RETURN the generated fields in
 *    `result.translations`; nothing is persisted — the editor keeps them as
 *    drafts and the explicit Save confirms them.
 * Ownership is re-checked at claim time either way.
 */
async function handleTranslateEntity(job: AiJob, log?: FastifyBaseLogger): Promise<JobOutcome> {
  const raw = (job.input ?? {}) as {
    entity?: unknown;
    id?: unknown;
    locales?: unknown;
    useAi?: unknown;
    draftOnly?: unknown;
    source?: unknown;
  };
  const entity: EntityKind | null =
    raw.entity === 'org' || raw.entity === 'queue' ? (raw.entity as EntityKind) : null;
  const id = typeof raw.id === 'string' ? raw.id : '';
  const locales = parseLocaleList(raw.locales);
  const draftOnly = raw.draftOnly === true;
  const useAi = raw.useAi !== false;
  if (!entity || !id || locales.length === 0) throw new Error('invalid_job_input');
  if (locales.length > MAX_LOCALES_PER_JOB) throw new Error('too_many_locales');

  if (!(await canTranslateEntity(entity, id, job.user_id))) throw new Error('forbidden');
  const canonical = await loadCanonical(entity, id);
  if (!canonical) throw new Error('not_found');
  const names = await languageNames(locales);

  if (draftOnly) {
    return translateEntityDraft(entity, locales, useAi, raw.source, canonical, names, log);
  }

  const applied: string[] = [];
  const skipped: { locale: string; reason: string }[] = [];
  let last: EntityTranslation | null = null;

  for (const locale of locales) {
    if (locale === canonical.defaultLocale) {
      skipped.push({ locale, reason: 'default_locale' });
      continue;
    }
    const languageName = names.get(locale);
    if (!languageName) {
      skipped.push({ locale, reason: 'unknown_language' });
      continue;
    }
    last = await translateEntityContent(
      canonical.content,
      canonical.defaultLocale,
      locale,
      languageName,
      useAi,
      log,
    );
    await applyAiTranslation(entity, id, locale, last.content, {
      userId: job.user_id,
      provider: last.provider,
      model: last.model,
    });
    // Category names are queue content, separate from the interface locale file.
    if (entity === 'queue') {
      await translateQueueAssignmentNames(
        id,
        locale,
        canonical.defaultLocale,
        languageName,
        useAi,
        job.user_id,
        log,
      );
    }
    applied.push(locale);
  }

  return {
    result: { applied, skipped },
    provider: last?.provider ?? null,
    model: last?.model ?? null,
    usage: last?.usage ?? null,
  };
}

/**
 * Translate a queue's category (assignment) names/descriptions into one locale
 * and persist them. Provider calls happen per assignment (the entity prompt
 * takes a single content object), but every write lands in one transaction, so
 * a mid-loop failure cannot leave a locale half-translated; the existence
 * re-check inside the transaction keeps a concurrent job from double-inserting.
 */
async function translateQueueAssignmentNames(
  queueId: string,
  locale: string,
  from: string,
  languageName: string,
  useAi: boolean,
  userId: string,
  log?: FastifyBaseLogger,
): Promise<void> {
  const assignments = await sql<{ id: string; name: string; description: string | null }[]>`
    select a.id, a.name, a.description from queue_assignments a
    join queues q on q.id = ${queueId}
    where a.queue_id = q.id or a.organization_id = q.organization_id`;
  const pending: { id: string; name: string; description: string | null }[] = [];
  for (const assignment of assignments) {
    const [existing] = await sql`
      select name from queue_assignment_translations
      where assignment_id = ${assignment.id} and locale = ${locale}`;
    if (existing?.name) continue;
    pending.push(assignment);
  }
  if (pending.length === 0) return;
  const translated: { id: string; name: string; description: string | null }[] = [];
  for (const assignment of pending) {
    const result = await translateEntityContent(
      normalizeContent({ name: assignment.name, description: assignment.description }),
      from,
      locale,
      languageName,
      useAi,
      log,
    );
    translated.push({
      id: assignment.id,
      name: result.content.name,
      description: result.content.description,
    });
  }
  await sql.begin(async (tx) => {
    for (const row of translated) {
      const [existing] = await tx`
        select name from queue_assignment_translations
        where assignment_id = ${row.id} and locale = ${locale}`;
      if (existing?.name) continue;
      await tx`
        insert into queue_assignment_translations (assignment_id, locale, name, description, updated_by)
        values (${row.id}, ${locale}, ${row.name},
          ${row.description}, ${userId})
        on conflict (assignment_id, locale) do nothing`;
    }
  });
}

/**
 * Draft-only entity translation: translate the editor's current source
 * snapshot and return the generated fields (with their content hash, so the
 * Save that later confirms them can stamp the AI origin) without touching any
 * stored translation. The source language is the entity's stored default
 * locale (authoritative, not client input).
 */
async function translateEntityDraft(
  entity: EntityKind,
  locales: string[],
  useAi: boolean,
  rawSource: unknown,
  canonical: CanonicalData,
  names: Map<string, string>,
  log?: FastifyBaseLogger,
): Promise<JobOutcome> {
  const source = normalizeContent((rawSource ?? {}) as Partial<Record<TranslationField, unknown>>);
  const translations: Record<string, EntityContent & { contentHash: string }> = {};
  const errors: Record<string, string> = {};
  let last: EntityTranslation | null = null;

  for (const locale of locales) {
    if (locale === canonical.defaultLocale) {
      errors[locale] = 'default_locale';
      continue;
    }
    const languageName = names.get(locale);
    if (!languageName) {
      errors[locale] = 'unknown_language';
      continue;
    }
    try {
      const translated = await translateEntityContent(
        source,
        canonical.defaultLocale,
        locale,
        languageName,
        useAi,
        log,
      );
      translations[locale] = {
        ...translated.content,
        contentHash: contentHash(translated.content),
      };
      last = translated;
    } catch (err) {
      errors[locale] = err instanceof Error ? err.message : String(err);
    }
  }

  if (Object.keys(translations).length === 0) {
    throw new Error(
      `draft translation failed: ${Object.values(errors).join(' | ') || 'no locales'}`,
    );
  }
  return {
    result: { translations, ...(Object.keys(errors).length > 0 ? { errors } : {}) },
    provider: last?.provider ?? null,
    model: last?.model ?? null,
    usage: last?.usage ?? null,
  };
}

const HANDLERS: Record<string, (job: AiJob, log?: FastifyBaseLogger) => Promise<JobOutcome>> = {
  [AI_LOCALES_PURPOSE]: handleTranslateLocales,
  [AI_ENTITY_PURPOSE]: handleTranslateEntity,
};

/** Run one claimed job: record done + result, or requeue until attempts run out. */
async function finishJob(job: AiJob, log?: FastifyBaseLogger): Promise<void> {
  try {
    const handler = HANDLERS[job.purpose];
    if (!handler) throw new Error(`unknown ai purpose: ${job.purpose}`);
    const outcome = await handler(job, log);
    await sql`
      update ai_jobs set status = 'done',
        result = ${sql.json(outcome.result as never)},
        provider = ${outcome.provider}, model = ${outcome.model},
        usage = ${outcome.usage == null ? null : sql.json(outcome.usage as never)},
        error = null, finished_at = now()
      where id = ${job.id}`;
  } catch (err) {
    const cancelled =
      err instanceof LocaleTranslationCancelled || (await isCancelRequested(job.id));
    if (cancelled) {
      await sql`
        update ai_jobs set status = 'cancelled', error = 'cancelled by user',
          cancel_requested = false, finished_at = now()
        where id = ${job.id}`;
      log?.info({ jobId: job.id, purpose: job.purpose }, 'ai job cancelled');
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    const failed = job.attempts >= job.max_attempts;
    await sql`
      update ai_jobs set status = ${failed ? 'failed' : 'queued'},
        error = ${message}, finished_at = ${failed ? new Date() : null}
      where id = ${job.id}`;
    log?.warn(
      { jobId: job.id, purpose: job.purpose, attempts: job.attempts, failed, err: message },
      'ai job failed',
    );
  }
}

/**
 * Requeue 'running' rows that cannot still be running. The default scope is
 * shared by replicas, so it only requeues rows older than
 * STALE_RUNNING_MINUTES (a live replica may own them). Non-default scopes are
 * single-worker by construction (dev/test `JOB_SCOPE`): at startup everything
 * left 'running' belongs to a dead process and is requeued at once — a dev
 * backend restart must not leave the UI polling a stuck job for 30 minutes.
 */
async function requeueStaleRunningJobs(atStartup = false): Promise<void> {
  if (atStartup && config.jobScope !== 'default') {
    // A dev restart is not a failed attempt: requeue and give the job its full
    // retry budget back, or a long locale run could die after repeated restarts
    // even though its checkpoint is still resumable.
    await sql`
      update ai_jobs set status = 'queued', started_at = null, attempts = 0
      where status = 'running' and scope = ${config.jobScope}`;
    return;
  }
  await sql`
    update ai_jobs set status = 'queued', started_at = null
    where status = 'running' and scope = ${config.jobScope}
      and started_at < now() - ${STALE_RUNNING_MINUTES} * interval '1 minute'`;
}

/** Process queued jobs one at a time; returns how many were handled. */
export async function runAiJobPass(log?: FastifyBaseLogger): Promise<number> {
  // A crash can leave rows 'running'; requeue them so attempts eventually fail.
  await requeueStaleRunningJobs();
  let processed = 0;
  for (;;) {
    const job = await claimNextJob();
    if (!job) break;
    await finishJob(job, log);
    processed += 1;
    if (processed >= MAX_JOBS_PER_PASS) break;
  }
  return processed;
}

let timer: ReturnType<typeof setInterval> | null = null;
let passRunning = false;
let passQueued = false;
let listening = false;

export function startAiJobScheduler(log: FastifyBaseLogger): void {
  if (timer) return;
  const tick = async () => {
    if (passRunning) {
      passQueued = true;
      return;
    }
    passRunning = true;
    try {
      await runAiJobPass(log);
    } catch (err) {
      log.error({ err }, 'ai job pass failed');
    } finally {
      passRunning = false;
      if (passQueued) {
        passQueued = false;
        void tick();
      }
    }
  };
  if (!listening) {
    listening = true;
    void sql
      .listen('arrivio_ai_job', (scope) => {
        if (!scope || scope === config.jobScope) void tick();
      })
      .catch((err) => log.error({ err }, 'ai job listener failed'));
  }
  timer = setInterval(() => void tick(), 5000);
  timer.unref?.();
  // A restart orphaned whatever was running: heal this worker's scope before
  // the first tick (a job requeued here is claimed on the next pass).
  void requeueStaleRunningJobs(true).catch((err) =>
    log.error({ err }, 'startup job requeue failed'),
  );
  void tick();
}

export function stopAiJobScheduler(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
