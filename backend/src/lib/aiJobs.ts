import type { FastifyBaseLogger } from 'fastify';

import { config } from '../config';
import { sql } from '../db';
import { aiChat } from './ai';
import {
  translateLocaleFile,
  LocaleTranslationCancelled,
  type LocaleCheckpoint,
  type LocaleChunkProgress,
  type LocaleKeyFailure,
  type LocaleTranslator,
} from './locale-translation';
import { saveLanguageResource } from './locales';
import { getOrgRole, isAdmin } from './orgs';
import { getStaffRole } from './tickets';
import {
  loadLocaleTranslationCache,
  saveLocaleTranslationCache,
  isUsableCachedTranslation,
} from './translationCache';
import { translateTexts } from './textTranslate';
import { reportHeartbeat } from './heartbeat';
import {
  readEnglishLocale,
  flattenLocale,
  isTranslatableLeaf,
  pathKey,
  partialLocale,
  sourceEchoIssue,
  type LocaleJson,
} from './translate';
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

type AiJobStatus = 'queued' | 'running' | 'done' | 'failed';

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
  /** Durable stop flag; checked between chunks without detoasting `input`. */
  cancel_requested?: boolean;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
};

export type AiQuota = { allowed: boolean; used: number; limit: number; retryAt: string | null };

/** Rolling window of the weekly quota (`retryAt` math; the SQL mirrors it). */
const QUOTA_WINDOW_DAYS = 7;
/** Jobs handled per scheduler pass before yielding (bounded work per tick). */
const MAX_JOBS_PER_PASS = 10;
/** Activity watchdog is independent of a potentially hours-long queue pass. */
let lastWorkerActivity = Date.now();
let schedulerStopping = false;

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
    await sql`select pg_notify('attndio_ai_job', ${config.jobScope})`;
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
    const [active] = await tx<AiJob[]>`select * from ai_jobs
      where purpose = ${AI_LOCALES_PURPOSE} and scope = ${config.jobScope}
      and status in ('queued', 'running') order by created_at desc limit 1`;
    if (active) {
      const previous = active.input as LocaleJobInput;
      const requested = new Set(parseLocaleList(input.locales));
      const running = parseLocaleList(previous.locales);
      if (
        running.length === requested.size &&
        running.every((code) => requested.has(code)) &&
        (previous.useAi !== false) === (input.useAi !== false) &&
        (previous.force === true) === (input.force === true)
      )
        return active;
      throw new Error('locale_translation_in_progress');
    }
    // Without "Force regenerate", reuse a failed job with the same locale set,
    // or the failed-only retry of a partially completed job. Its checkpoint and
    // deferred chunks are more precise than starting from drafts and cache.
    if (input.force !== true) {
      const resumable = await tx<AiJob[]>`select * from ai_jobs
        where purpose = ${AI_LOCALES_PURPOSE} and scope = ${config.jobScope}
          and status in ('failed', 'done')
        order by created_at desc limit 20`;
      const requested = new Set(parseLocaleList(input.locales));
      const currentSource = stableStringify(readEnglishLocale());
      const match = resumable.find((job) => {
        const previous = (job.input ?? {}) as {
          locales?: unknown;
          source?: unknown;
        };
        const result = (job.result ?? {}) as {
          errors?: Record<string, string>;
          progress?: { errors?: Record<string, string> };
        };
        const codes = parseLocaleList(previous.locales);
        const failedCodes = Object.keys(result.errors ?? result.progress?.errors ?? {});
        const sameLocales =
          job.status === 'failed' &&
          codes.length === requested.size &&
          codes.every((code) => requested.has(code));
        const failedSubsetRetry =
          job.status === 'done' &&
          failedCodes.length === requested.size &&
          failedCodes.every((code) => requested.has(code));
        return (
          (sameLocales || failedSubsetRetry) &&
          previous.source !== undefined &&
          stableStringify(previous.source) === currentSource
        );
      });
      if (match) {
        const previous = (match.input ?? {}) as Record<string, unknown>;
        const nextInput: Record<string, unknown> = {
          ...previous,
          locales: [...requested],
          useAi: input.useAi !== false,
          force: false,
          source: previous.source ?? readEnglishLocale(),
        };
        delete nextInput.cancelRequested;
        const [job] = await tx<AiJob[]>`
          update ai_jobs set status = 'queued', input = ${sql.json(nextInput as never)},
            attempts = 0, started_at = null, finished_at = null,
            error = null, cancel_requested = false
          where id = ${match.id} returning *`;
        await tx`select pg_notify('attndio_ai_job', ${config.jobScope})`;
        return job;
      }
    }
    const [job] = await tx<AiJob[]>`insert into ai_jobs (user_id, purpose, scope, input)
      values (${userId}, ${AI_LOCALES_PURPOSE}, ${config.jobScope},
        ${sql.json({ ...input, source: readEnglishLocale() } as never)}) returning *`;
    await tx`select pg_notify('attndio_ai_job', ${config.jobScope})`;
    return job;
  });
}

/** Columns the status-polling routes read. `input` (the locale checkpoint can
 *  reach multiple MB mid-job) is excluded: a fat row polled every few seconds
 *  was metered as database egress and burned ~7 GB/day (Nov 2026).
 *  `input_locales` carries just the locale list so clientJob() can render the
 *  "for N languages" count without the full input. */
const SLIM_JOB_COLUMNS = sql`
  id, user_id, purpose, scope, status, error, provider, model,
  attempts, max_attempts, created_at, started_at, finished_at,
  input -> 'locales' as input_locales`;

/** Locale-job `result` without the generated file bodies: the panel only needs
 *  `progress` and the completed locale codes. `progress.completed` is exactly
 *  the set of saved locales (`Object.keys(files)` on every checkpoint), so the
 *  multi-MB `result.files` blob is never touched. Selecting it on each 5s poll
 *  was metered as database egress on the live project. */
const COMPACT_RESULT = sql`
  jsonb_build_object(
    'progress', result -> 'progress',
    'files', coalesce(
      (select jsonb_object_agg(code, true)
       from jsonb_array_elements_text(
         coalesce(result -> 'progress' -> 'completed', '[]'::jsonb)
       ) code),
      '{}'::jsonb
    )
  )`;

export async function getLatestLocaleJob(): Promise<AiJob | null> {
  const [job] = await sql<AiJob[]>`select ${SLIM_JOB_COLUMNS}, ${COMPACT_RESULT} as result
    from ai_jobs
    where purpose = ${AI_LOCALES_PURPOSE} and scope = ${config.jobScope}
    order by (status in ('queued', 'running')) desc, created_at desc limit 1`;
  return job ?? null;
}

/** One job by id; callers are responsible for the access check. Slim columns by
 *  default (status polling); pass `withInput` when the caller reads the job
 *  input — the locale checkpoint can reach multiple MB mid-job. */
export async function getAiJob(id: string, opts?: { withInput?: boolean }): Promise<AiJob | null> {
  if (opts?.withInput) {
    const [job] = await sql<AiJob[]>`
      select ${SLIM_JOB_COLUMNS}, result, input, usage from ai_jobs where id = ${id}`;
    return job ?? null;
  }
  const [job] = await sql<AiJob[]>`
    select ${SLIM_JOB_COLUMNS}, result from ai_jobs where id = ${id}`;
  return job ?? null;
}

/** Atomically claim the oldest queued job of this scope (skip locked). */
async function claimNextJob(): Promise<AiJob | null> {
  const [job] = await sql<AiJob[]>`
    update ai_jobs set status = 'running', started_at = now(), attempts = attempts + 1, error = null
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

/** Persist the rejected candidate (`previous`, bounded) alongside the
 *  diagnostic fields: the admin Fix dialog offers it as the starting point
 *  for a manual edit. Polling compaction (`clientJob` in routes/ai-jobs)
 *  still strips per-key records from API responses, so the rejected strings
 *  never become polling egress; per-chunk checkpoint writes only grow by a
 *  few hundred bytes per unresolved key. */
const PREVIOUS_MAX_CHARS = 300;
export function slimLocaleFailures(
  failures: Record<string, LocaleKeyFailure> | undefined,
): Record<string, LocaleKeyFailure> | undefined {
  if (!failures) return undefined;
  return Object.fromEntries(
    Object.entries(failures).map(([key, failure]) => [
      key,
      failure.previous && failure.previous.length > PREVIOUS_MAX_CHARS
        ? { ...failure, previous: failure.previous.slice(0, PREVIOUS_MAX_CHARS) }
        : failure,
    ]),
  );
}

/**
 * Per-locale resume state lives outside `ai_jobs.input`: a chunk write touches
 * one small row instead of the whole multi-MB checkpoint blob. The job input
 * keeps only the locale list, provider choice and the source snapshot.
 */
async function loadLocaleCheckpoints(
  jobId: string,
  locales: string[],
): Promise<Map<string, LocaleCheckpoint>> {
  const rows = await sql<{ locale: string; checkpoint: LocaleCheckpoint }[]>`
    select locale, checkpoint from ai_job_checkpoints
    where job_id = ${jobId} and locale in ${sql(locales)}`;
  return new Map(rows.map((row) => [row.locale, row.checkpoint]));
}

async function saveLocaleCheckpoint(
  jobId: string,
  locale: string,
  checkpoint: LocaleCheckpoint,
): Promise<void> {
  await sql`
    insert into ai_job_checkpoints (job_id, locale, checkpoint, updated_at)
    values (${jobId}, ${locale}, ${sql.json(checkpoint as never)}, now())
    on conflict (job_id, locale) do update set
      checkpoint = excluded.checkpoint, updated_at = now()`;
}

async function deleteLocaleCheckpoint(jobId: string, locale: string): Promise<void> {
  await sql`delete from ai_job_checkpoints where job_id = ${jobId} and locale = ${locale}`;
}

/**
 * Translate the English locale file into every requested locale. Partial-safe:
 * finished locales are saved as PG drafts and returned even when others fail
 * (reported in `result.errors`), with one retry pass over the failures.
 */
async function handleTranslateLocales(job: AiJob, log?: FastifyBaseLogger): Promise<JobOutcome> {
  const input = (job.input ?? {}) as {
    locales?: unknown;
    useAi?: unknown;
    force?: unknown;
    source?: unknown;
  };
  const useAi = input.useAi !== false;
  const forceCache = input.force === true;
  const cache = config.ai.localeCache
    ? { load: loadLocaleTranslationCache, save: saveLocaleTranslationCache }
    : undefined;
  const locales = parseLocaleList(input.locales);
  if (locales.length === 0) throw new Error('locales_required');
  if (locales.length > MAX_LOCALES_PER_JOB) throw new Error('too_many_locales');
  const source =
    input.source && typeof input.source === 'object' && !Array.isArray(input.source)
      ? (input.source as LocaleJson)
      : readEnglishLocale();
  const checkpoints = await loadLocaleCheckpoints(job.id, locales);
  const names = await languageNames(locales);
  const files: Record<string, true> = {};
  const previousProgress = (job.result as { progress?: { errors?: Record<string, string> } } | null)
    ?.progress;
  const errors: Record<string, string> = Object.fromEntries(
    Object.entries(previousProgress?.errors ?? {}).filter(([locale]) => locales.includes(locale)),
  );
  const unresolvedFailures = () => {
    const failures: Record<string, NonNullable<LocaleCheckpoint['failures']>> = {};
    for (const locale of locales) {
      const current = checkpoints.get(locale)?.failures;
      if (current && Object.keys(current).length > 0) failures[locale] = current;
    }
    return failures;
  };
  // Holder object: TS cannot track closure assignments on a plain `let`.
  const last: {
    meta: { provider: string | null; model: string | null; usage: unknown } | null;
  } = { meta: null };

  // Small checkpoints survive worker restarts without retranslating saved languages.
  if (!forceCache) {
    const drafts = await sql<
      { code: string; data: unknown }[]
    >`select code, data from language_resources where code in ${sql(locales)}`;
    const sourceLeaves = flattenLocale(source).filter(isTranslatableLeaf);
    for (const draft of drafts) {
      if (!draft.data || typeof draft.data !== 'object' || Array.isArray(draft.data)) continue;
      if (sourceEchoIssue(source, draft.data as LocaleJson)) continue;
      const values = new Map(
        flattenLocale(draft.data as LocaleJson).map((leaf) => [pathKey(leaf.path), leaf.value]),
      );
      const accepted = sourceLeaves.filter((leaf) => {
        const value = values.get(pathKey(leaf.path));
        return (
          typeof value === 'string' && isUsableCachedTranslation(leaf.value, value, draft.code)
        );
      });
      if (accepted.length === sourceLeaves.length) files[draft.code] = true;
      else {
        // Recheck completed drafts after a validator update; retain every usable leaf.
        const state = (checkpoints.get(draft.code) ?? { values: {} });
        for (const leaf of accepted)
          state.values[pathKey(leaf.path)] = values.get(pathKey(leaf.path))!;
        checkpoints.set(draft.code, state);
      }
    }
  }
  let chunkProgress: LocaleChunkProgress | null = null;
  let lastTranslator =
    (job.result as { progress?: { lastTranslator?: LocaleTranslator } } | null)?.progress
      ?.lastTranslator ?? null;
  const checkpoint = async (currentLocale: string | null) => {
    if (chunkProgress?.lastTranslator) lastTranslator = chunkProgress.lastTranslator;
    lastWorkerActivity = Date.now();
    const result = {
      progress: {
        completed: Object.keys(files),
        errors,
        currentLocale,
        total: locales.length,
        ...(chunkProgress
          ? { ...chunkProgress, failures: slimLocaleFailures(chunkProgress.failures) }
          : null),
        failures: Object.fromEntries(
          Object.entries(unresolvedFailures()).map(([locale, failures]) => [
            locale,
            slimLocaleFailures(failures),
          ]),
        ),
        lastTranslator,
        currentTranslator: currentLocale ? (chunkProgress?.currentTranslator ?? null) : null,
      },
    };
    await sql`update ai_jobs set result = ${sql.json(result)} where id = ${job.id}`;
    if (currentLocale) {
      const state = checkpoints.get(currentLocale);
      if (state) await saveLocaleCheckpoint(job.id, currentLocale, state);
    }
  };
  const translateOne = async (locale: string) => {
    chunkProgress = null;
    await checkpoint(locale);
    let localeCheckpoint = checkpoints.get(locale);
    if (!localeCheckpoint) {
      localeCheckpoint = { values: {} };
      checkpoints.set(locale, localeCheckpoint);
    }
    try {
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
          shouldStop: async () => {
            if (schedulerStopping) return true;
            const [row] = await sql<
              { cancel: boolean }[]
            >`select cancel_requested as cancel from ai_jobs where id = ${job.id}`;
            return row?.cancel === true;
          },
        },
      );
      await saveLanguageResource(locale, translated.file, job.user_id);
      files[locale] = true;
      checkpoints.delete(locale);
      await deleteLocaleCheckpoint(job.id, locale);
      last.meta = translated;
      delete errors[locale];
    } catch (err) {
      errors[locale] = err instanceof Error ? err.message : String(err);
      const values = localeCheckpoint.values;
      const accepted = new Map(
        flattenLocale(source)
          .filter(isTranslatableLeaf)
          .filter((leaf) => {
            const value = values[pathKey(leaf.path)];
            return (
              typeof value === 'string' && isUsableCachedTranslation(leaf.value, value, locale)
            );
          })
          .map((leaf) => [pathKey(leaf.path), values[pathKey(leaf.path)]]),
      );
      const partial = partialLocale(source, accepted);
      if (accepted.size && !sourceEchoIssue(source, partial)) {
        // Save a publishable sparse draft, while keeping the incomplete error
        // and checkpoint. A later selection reuses it and repairs only gaps.
        await saveLanguageResource(locale, partial, job.user_id);
      }
      await saveLocaleCheckpoint(job.id, locale, localeCheckpoint);
      if (err instanceof LocaleTranslationCancelled) throw err;
    }
    await checkpoint(null);
  };

  for (const locale of locales) {
    if (locale in files) continue;
    await translateOne(locale);
  }

  // One retry pass over the failures: with several free tiers in the chain a
  // failure is usually a transient rate limit, and per-locale retries keep a
  // long "select all" run from dropping a language.
  const failed = Object.keys(errors);
  if (failed.length > 0 && Object.keys(files).length > 0) {
    for (const locale of failed) {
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
        failures: unresolvedFailures(),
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
    const outcome = await handler(
      job,
      log?.child({ jobId: job.id, purpose: job.purpose, scope: job.scope }),
    );
    await sql`
      update ai_jobs set status = 'done',
        result = ${sql.json(outcome.result as never)},
        provider = ${outcome.provider}, model = ${outcome.model},
        usage = ${outcome.usage == null ? null : sql.json(outcome.usage as never)},
        error = null, finished_at = now()
      where id = ${job.id}`;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const paused = schedulerStopping && err instanceof LocaleTranslationCancelled;
    const failed =
      !paused && (err instanceof LocaleTranslationCancelled || job.attempts >= job.max_attempts);
    await sql`
      update ai_jobs set status = ${failed ? 'failed' : 'queued'},
        error = ${paused ? 'worker stopped; progress retained' : message}, finished_at = ${failed ? new Date() : null},
        attempts = case when ${paused} then greatest(attempts - 1, 0) else attempts end,
        cancel_requested = case when ${failed} then cancel_requested else false end
      where id = ${job.id}`;
    log?.warn(
      { jobId: job.id, purpose: job.purpose, attempts: job.attempts, failed, err: message },
      'ai job failed',
    );
  }
}

/** Reclaim job bloat at most once an hour, from the worker pass (never a
 *  request path). Finished locale jobs keep only their locale list after a
 *  day, per-locale checkpoints are dropped after a week, and old jobs after a
 *  month. The source snapshot is what the resume matcher needs. */
let lastCleanupAt = 0;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
export async function cleanupAiJobs(now = Date.now()): Promise<void> {
  if (now - lastCleanupAt < CLEANUP_INTERVAL_MS) return;
  lastCleanupAt = now;
  await sql`
    update ai_jobs set input = jsonb_build_object('locales', input -> 'locales')
    where purpose = ${AI_LOCALES_PURPOSE} and status in ('done', 'failed')
      and finished_at < now() - interval '1 day' and input ? 'source'`;
  await sql`
    delete from ai_job_checkpoints c using ai_jobs j
    where c.job_id = j.id and j.status in ('done', 'failed')
      and j.finished_at < now() - interval '7 days'`;
  await sql`
    delete from ai_jobs
    where status in ('done', 'failed') and finished_at < now() - interval '30 days'`;
}

/** Process queued jobs one at a time; returns how many were handled. */
export async function runAiJobPass(log?: FastifyBaseLogger): Promise<number> {
  // One session lock per scope: a live long job must never be reclaimed by a replica.
  const connection = await sql.reserve();
  let locked = false;
  try {
    const [row] = await connection<
      { locked: boolean }[]
    >`select pg_try_advisory_lock(hashtext('arrivio:ai-worker'), hashtext(${config.jobScope})) as locked`;
    locked = row.locked;
    if (!locked) return 0;
    // Holding the scope lock proves that any running row was orphaned.
    await sql`update ai_jobs set status = 'queued', started_at = null
      where status = 'running' and scope = ${config.jobScope}`;
    let processed = 0;
    for (;;) {
      const job = await claimNextJob();
      if (!job) break;
      lastWorkerActivity = Date.now();
      await finishJob(job, log);
      processed += 1;
      if (schedulerStopping || processed >= MAX_JOBS_PER_PASS) break;
    }
    await cleanupAiJobs().catch((err) => log?.warn({ err }, 'ai job cleanup failed'));
    return processed;
  } finally {
    try {
      if (locked)
        await connection`select pg_advisory_unlock(hashtext('arrivio:ai-worker'), hashtext(${config.jobScope}))`;
    } finally {
      connection.release();
    }
  }
}

const activeSchedulerTasks = new Set<Promise<unknown>>();
function trackSchedulerTask<T>(task: Promise<T>): Promise<T> {
  activeSchedulerTasks.add(task);
  void task.finally(() => activeSchedulerTasks.delete(task)).catch(() => {});
  return task;
}

let timer: ReturnType<typeof setInterval> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let heartbeatRunning = false;
let workerFailed = false;
let passRunning = false;
let passQueued = false;
let listening = false;

export function startAiJobScheduler(log: FastifyBaseLogger): void {
  if (timer) return;
  schedulerStopping = false;
  const tick = async () => {
    if (schedulerStopping) return;
    if (passRunning) {
      passQueued = true;
      return;
    }
    passRunning = true;
    try {
      await trackSchedulerTask(runAiJobPass(log));
      workerFailed = false;
      if (!schedulerStopping) reportHeartbeat('aiJobs');
    } catch (err) {
      workerFailed = true;
      log.error({ err }, 'ai job pass failed');
      reportHeartbeat('aiJobs', 'fail');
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
    void trackSchedulerTask(
      sql.listen('attndio_ai_job', (scope) => {
        if (!scope || scope === config.jobScope) void tick();
      }),
    ).catch((err) => log.error({ err }, 'ai job listener failed'));
  }
  timer = setInterval(() => void tick(), 5000);
  timer.unref?.();
  const heartbeat = async () => {
    if (heartbeatRunning) return;
    heartbeatRunning = true;
    try {
      await sql`select 1`;
      const stalled = passRunning && Date.now() - lastWorkerActivity > 10 * 60_000;
      reportHeartbeat('aiJobs', workerFailed || stalled ? 'fail' : 'ok');
    } catch (err) {
      log.error({ err }, 'ai worker heartbeat failed');
      reportHeartbeat('aiJobs', 'fail');
    } finally {
      heartbeatRunning = false;
    }
  };
  heartbeatTimer = setInterval(() => void trackSchedulerTask(heartbeat()), 30_000);
  heartbeatTimer.unref?.();
  void trackSchedulerTask(heartbeat());
  void tick();
}

export function stopAiJobScheduler(): void {
  schedulerStopping = true;
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

/** Keep the database pool open until in-flight requests have saved their checkpoints. */
export async function drainAiJobScheduler(): Promise<void> {
  stopAiJobScheduler();
  while (activeSchedulerTasks.size) await Promise.allSettled([...activeSchedulerTasks]);
}
