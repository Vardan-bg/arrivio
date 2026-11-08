import type { FastifyBaseLogger } from 'fastify';

import { config } from '../config';
import { aiChat, type AiChatResult } from './ai';
import { translateTexts } from './textTranslate';
import {
  chunkLocaleLeaves,
  flattenLocale,
  localeChunkEntries,
  pathKey,
  pathString,
  placeholdersMatch,
  rehydrateLocale,
  scriptIssue,
  sourceEchoIssue,
  type LocaleJson,
  type LocaleLeaf,
} from './translate';

export type LocaleTranslator = {
  provider: string;
  model: string | null;
  locale: string;
  chunk?: number;
  attempt: number;
};
export type LocaleChunkProgress = {
  chunksDone: number;
  chunksTotal: number;
  stringsDone: number;
  stringsTotal: number;
  attempt: number;
  fallbackStrings: number;
  currentTranslator: LocaleTranslator | null;
  lastTranslator: LocaleTranslator | null;
  deferredChunks: number[];
  deferredStrings: number;
  lastFailure?: { provider: string; model: string; reason: string };
  updatedAt?: string;
  phase: 'translating' | 'retrying' | 'incomplete';
};
export type LocaleCheckpoint = {
  values: Record<string, string>;
  chunkMaxChars?: number;
  provider?: string | null;
  model?: string | null;
  textFallback?: Record<string, string>;
  lastTranslator?: LocaleTranslator;
  deferredChunks?: number[];
};

/** Persisted translation memory for UI locale strings (see translationCache.ts). */
export type LocaleTranslationCache = {
  load: (locale: string, leaves: LocaleLeaf[]) => Promise<Map<string, string>>;
  save: (
    locale: string,
    entries: { key: string; source: string; translated: string }[],
    provider: string | null,
    model: string | null,
  ) => Promise<void>;
};

export type LocaleTranslationOptions = {
  /** Re-translate every string even when the cache has a value. */
  forceCache?: boolean;
  cache?: LocaleTranslationCache;
  /** Checked between chunks/repairs so Stop keeps already accepted strings. */
  shouldStop?: () => Promise<boolean>;
};

class CheckpointPersistenceError extends Error {}

/** Stop was requested by the admin; accepted checkpoint values stay durable. */
export class LocaleTranslationCancelled extends Error {}

/** Keep validated strings private until the complete locale can become a draft. */
export async function translateLocaleFile(
  source: LocaleJson,
  locale: string,
  languageName: string,
  useAi: boolean,
  log?: FastifyBaseLogger,
  checkpoint: LocaleCheckpoint = { values: {} },
  persist: (progress: LocaleChunkProgress) => Promise<void> = async () => {},
  options: LocaleTranslationOptions = {},
) {
  const leaves = flattenLocale(source);
  const cache = options.cache;
  const forceCache = options.forceCache === true;
  const has = (leaf: LocaleLeaf) => typeof checkpoint.values[pathKey(leaf.path)] === 'string';
  const ensureNotStopped = async () => {
    if (await options.shouldStop?.()) throw new LocaleTranslationCancelled('cancelled by user');
  };
  // The final content gate for every provider path: an English echo must never
  // become a draft (Latin-script locales have no per-string script check).
  const finish = (file: LocaleJson) => {
    const echo = sourceEchoIssue(source, file);
    if (echo) throw new Error(`untranslated locale: ${echo}`);
    return file;
  };
  const saveProgress = async (progress: LocaleChunkProgress) => {
    try {
      await persist(progress);
    } catch (error) {
      throw new CheckpointPersistenceError(error instanceof Error ? error.message : String(error));
    }
  };
  // A checkpoint never bypasses the same guards applied to fresh provider output.
  for (const leaf of leaves) {
    const value = checkpoint.values[pathKey(leaf.path)];
    if (
      typeof value === 'string' &&
      (!placeholdersMatch(leaf.value, value) || scriptIssue(value, locale, leaf.value))
    )
      delete checkpoint.values[pathKey(leaf.path)];
  }
  await ensureNotStopped();
  let currentTranslator: LocaleTranslator | null = null;
  // Older checkpoints already carry the last successful provider/model.
  let lastTranslator =
    checkpoint.lastTranslator ??
    (checkpoint.provider
      ? {
          provider: checkpoint.provider,
          model: checkpoint.model ?? null,
          locale,
          attempt: 0,
        }
      : null);
  if (!useAi) {
    if (cache && !forceCache) {
      try {
        const cached = await cache.load(locale, leaves);
        for (const leaf of leaves) {
          const key = pathKey(leaf.path);
          if (!has(leaf) && cached.has(key)) checkpoint.values[key] = cached.get(key)!;
        }
      } catch (error) {
        log?.warn({ err: error }, 'locale cache load failed');
      }
    }
    const pending = leaves.filter((leaf) => !has(leaf));
    const textProgress = () =>
      saveProgress({
        chunksDone: pending.length === 0 ? 1 : lastTranslator ? 1 : 0,
        chunksTotal: 1,
        stringsDone: leaves.filter(has).length,
        stringsTotal: leaves.length,
        attempt: 1,
        fallbackStrings: 0,
        currentTranslator,
        lastTranslator,
        deferredChunks: [],
        deferredStrings: 0,
        phase: 'translating',
      });
    if (pending.length > 0) {
      for (const batch of chunkLocaleLeaves(pending, 6000)) {
        await ensureNotStopped();
        const translated = await translateTexts(
          batch.map((leaf) => leaf.value),
          'en',
          locale,
          log,
          async (provider) => {
            currentTranslator = { provider, model: 'translate-api', locale, chunk: 1, attempt: 1 };
            await textProgress();
          },
          ensureNotStopped,
        );
        if (!translated) throw new Error('no text translation provider configured');
        if (translated.values.length !== batch.length)
          throw new Error('translation count mismatch');
        lastTranslator = {
          provider: translated.provider,
          model: translated.model,
          locale,
          chunk: 1,
          attempt: 1,
        };
        checkpoint.lastTranslator = lastTranslator;
        const entries: { key: string; source: string; translated: string }[] = [];
        const invalid: string[] = [];
        batch.forEach((leaf, index) => {
          const value = translated.values[index];
          const issue = !placeholdersMatch(leaf.value, value)
            ? 'changed placeholders'
            : leaf.value.trim() && !value.trim()
              ? 'empty translation'
              : scriptIssue(value, locale, leaf.value);
          if (issue) {
            invalid.push(`${pathString(leaf.path)}: ${issue}`);
            return;
          }
          checkpoint.values[pathKey(leaf.path)] = value;
          {
            entries.push({ key: pathString(leaf.path), source: leaf.value, translated: value });
          }
        });
        if (cache && entries.length > 0) {
          try {
            await cache.save(locale, entries, translated.provider, translated.model);
          } catch (error) {
            log?.warn({ err: error }, 'locale cache save failed');
          }
        }
        await textProgress();
        if (invalid.length)
          throw new Error(`invalid translations: ${invalid.slice(0, 5).join('; ')}`);
      }
    } else if (!lastTranslator) {
      lastTranslator = { provider: 'cache', model: null, locale, chunk: 1, attempt: 1 };
      checkpoint.lastTranslator = lastTranslator;
    }
    currentTranslator = null;
    await textProgress();
    return {
      file: finish(rehydrateLocale(source, new Map(Object.entries(checkpoint.values)))),
      provider: lastTranslator?.provider ?? null,
      model: lastTranslator?.model ?? null,
      usage: null,
    };
  }

  // Keep legacy in-progress locales on their original 3KB layout: deferred part
  // numbers and the progress UI must still identify the same strings on resume.
  const legacyCheckpoint =
    Object.keys(checkpoint.values).length > 0 ||
    checkpoint.lastTranslator ||
    checkpoint.provider ||
    checkpoint.deferredChunks?.length;
  const configuredChunkMaxChars = Math.max(
    1000,
    Math.min(12000, config.ai.localeChunkMaxChars || 6000),
  );
  const chunkMaxChars = (checkpoint.chunkMaxChars ??= legacyCheckpoint
    ? 3000
    : configuredChunkMaxChars);
  const chunks = chunkLocaleLeaves(leaves, chunkMaxChars);
  const deferred = new Map<number, unknown>();
  for (const part of checkpoint.deferredChunks ?? [])
    if (Number.isInteger(part) && part > 0 && part <= chunks.length)
      deferred.set(part, new Error('pending from previous attempt'));
  let phase: LocaleChunkProgress['phase'] = 'translating';
  if (cache && !forceCache) {
    try {
      const cached = await cache.load(locale, leaves);
      for (const leaf of leaves) {
        const key = pathKey(leaf.path);
        if (!has(leaf) && cached.has(key)) checkpoint.values[key] = cached.get(key)!;
      }
    } catch (error) {
      log?.warn({ err: error }, 'locale cache load failed');
    }
  }
  const progress = (attempt: number) => {
    checkpoint.deferredChunks = [...deferred.keys()];
    return saveProgress({
      chunksDone: chunks.filter((chunk) => chunk.every(has)).length,
      chunksTotal: chunks.length,
      stringsDone: leaves.filter(has).length,
      stringsTotal: leaves.length,
      attempt,
      fallbackStrings: Object.keys(checkpoint.textFallback ?? {}).length,
      currentTranslator,
      lastTranslator,
      deferredChunks: [...deferred.keys()],
      deferredStrings: [...deferred.keys()]
        .flatMap((part) => chunks[part - 1])
        .filter((leaf) => !has(leaf)).length,
      phase,
      lastFailure,
      updatedAt: new Date().toISOString(),
    });
  };
  let lastFailure: LocaleChunkProgress['lastFailure'];
  const rejectionCounts = new Map<string, number>();
  const exhausted = new Set<string>();
  const repairs: Record<string, { previous?: string; issue: string }> = {};
  let usage: unknown = null;
  let chunkNumber = 0;
  const run = async (batch: LocaleLeaf[], attempt: number): Promise<void> => {
    await ensureNotStopped();
    const pending = batch.filter((leaf) => !has(leaf));
    if (!pending.length) return;
    if (pending.every((leaf) => exhausted.has(pathString(leaf.path))))
      throw new Error(
        `repeated validation failures: ${pending
          .slice(0, 5)
          .map(
            (leaf) =>
              `${pathString(leaf.path)}: ${repairs[pathString(leaf.path)]?.issue ?? 'invalid translation'}`,
          )
          .join('; ')}; manual review required`,
      );
    await progress(attempt);
    const validate = async (result: AiChatResult) => {
      const json = result.json;
      if (!json || typeof json !== 'object' || Array.isArray(json))
        throw new Error('response is not a JSON object keyed by locale path');
      const entries = json as Record<string, unknown>;
      const errors: string[] = [];
      const accepted: LocaleLeaf[] = [];
      let changed = false;
      for (const leaf of pending) {
        if (has(leaf)) continue;
        const key = pathString(leaf.path),
          value = entries[key];
        const issue =
          typeof value !== 'string'
            ? 'missing translation'
            : leaf.value.trim() && !value.trim()
              ? 'empty translation'
              : !placeholdersMatch(leaf.value, value)
                ? 'changed placeholders'
                : scriptIssue(value, locale, leaf.value);
        if (issue) {
          const fingerprint = `${key}:${issue}`;
          const count = (rejectionCounts.get(fingerprint) ?? 0) + 1;
          rejectionCounts.set(fingerprint, count);
          if (count >= 3) exhausted.add(key);
          repairs[key] = { previous: typeof value === 'string' ? value : undefined, issue };
          errors.push(`${key}: ${issue}`);
        } else {
          checkpoint.values[pathKey(leaf.path)] = value as string;
          delete repairs[key];
          accepted.push(leaf);
          changed = true;
        }
      }
      if (changed) {
        checkpoint.provider = result.provider;
        checkpoint.model = result.model;
        lastTranslator = {
          provider: result.provider,
          model: result.model,
          locale,
          chunk: chunkNumber,
          attempt,
        };
        checkpoint.lastTranslator = lastTranslator;
        currentTranslator = null;
        usage = result.usage;
        await progress(attempt);
        if (cache && accepted.length > 0) {
          try {
            await cache.save(
              locale,
              accepted.map((leaf) => ({
                key: pathString(leaf.path),
                source: leaf.value,
                translated: checkpoint.values[pathKey(leaf.path)],
              })),
              result.provider,
              result.model,
            );
          } catch (error) {
            log?.warn({ err: error }, 'locale cache save failed');
          }
        }
      }
      log?.info(
        {
          locale,
          provider: result.provider,
          model: result.model,
          requested: pending.length,
          accepted: accepted.length,
          rejected: errors.length,
          usage: result.usage,
        },
        'locale response validated',
      );
      if (errors.length) throw new Error(`invalid translations: ${errors.slice(0, 5).join('; ')}`);
    };
    const requestInput = () => {
      const entries = localeChunkEntries(pending.filter((leaf) => !has(leaf)));
      const feedback = Object.fromEntries(
        Object.keys(entries)
          .filter((key) => repairs[key])
          .map((key) => [key, repairs[key]]),
      );
      return {
        entries,
        locale,
        languageName,
        ...(Object.keys(feedback).length ? { repairs: feedback } : {}),
      };
    };
    try {
      // Larger batches can produce longer responses; small repair requests keep
      // the original 60s deadline. aiChat also respects the global timeout cap.
      const requestChars = JSON.stringify(localeChunkEntries(pending)).length;
      const result = await aiChat({
        purpose: 'translate.locales',
        input: requestInput(),
        inputForAttempt: requestInput,
        log,
        validate,
        timeoutMs: Math.min(180_000, Math.max(60_000, Math.ceil(requestChars / 3000) * 45_000)),
        shouldFallback: (error) =>
          !pending
            .filter((leaf) => !has(leaf))
            .every((leaf) => exhausted.has(pathString(leaf.path))) &&
          !(
            error instanceof CheckpointPersistenceError ||
            error instanceof LocaleTranslationCancelled
          ),
        onProviderFailure: async (failure) => {
          lastFailure = failure;
          await progress(attempt);
        },
        onProviderStart: async ({ id, model }) => {
          await ensureNotStopped();
          currentTranslator = { provider: id, model, locale, chunk: chunkNumber, attempt };
          await progress(attempt);
        },
      });
      // Also guards test/custom callers that return a result without invoking validation.
      await validate(result);
    } catch (error) {
      if (
        error instanceof CheckpointPersistenceError ||
        error instanceof LocaleTranslationCancelled
      )
        throw error;
      currentTranslator = null;
      const remaining = pending.filter((leaf) => !has(leaf));
      if (!remaining.length) return;
      const repeated = remaining.every((leaf) => exhausted.has(pathString(leaf.path)));
      log?.warn(
        {
          locale,
          attempt,
          remaining: remaining.length,
          err: error instanceof Error ? error.message : String(error),
        },
        'locale chunk failed',
      );
      if (
        attempt >= 3 ||
        repeated ||
        (error instanceof Error && error.name === 'AiProvidersCoolingDown')
      ) {
        // Last resort after the full AI chain plus two scoped repair passes.
        // Later chunks still start with AI; one bad sentence never changes engines
        // for the rest of the locale.
        try {
          const fallback = await translateTexts(
            remaining.map((leaf) => leaf.value),
            'en',
            locale,
            log,
            async (provider) => {
              currentTranslator = {
                provider,
                model: 'translate-api',
                locale,
                chunk: chunkNumber,
                attempt,
              };
              await progress(attempt);
            },
            ensureNotStopped,
          );
          if (!fallback) throw error;
          if (fallback.values.length !== remaining.length)
            throw new Error('fallback translation count mismatch');
          try {
            await validate({
              json: Object.fromEntries(
                remaining.map((leaf, index) => [pathString(leaf.path), fallback.values[index]]),
              ),
              provider: fallback.provider,
              model: fallback.model,
              usage: null,
              text: '',
            });
          } finally {
            checkpoint.textFallback ??= {};
            for (const leaf of remaining)
              if (has(leaf)) checkpoint.textFallback[pathKey(leaf.path)] = fallback.provider;
            await progress(attempt);
          }
          log?.info(
            { locale, strings: remaining.length, provider: fallback.provider },
            'locale strings used last-resort text translation',
          );
          return;
        } catch (fallbackError) {
          if (
            fallbackError instanceof CheckpointPersistenceError ||
            fallbackError instanceof LocaleTranslationCancelled
          )
            throw fallbackError;
          throw new Error(
            `AI repair exhausted: ${error instanceof Error ? error.message : String(error)}; text fallback: ${fallbackError instanceof Error ? fallbackError.message : String(fallbackError)}`,
          );
        }
      }
      // Retry only missing/invalid strings; accepted strings are already durable.
      const middle = Math.ceil(remaining.length / 2);
      let failure: unknown;
      for (const subset of [remaining.slice(0, middle), remaining.slice(middle)]) {
        if (!subset.length) continue;
        try {
          await run(subset, attempt + 1);
        } catch (repairError) {
          if (
            repairError instanceof CheckpointPersistenceError ||
            repairError instanceof LocaleTranslationCancelled
          )
            throw repairError;
          failure ??= repairError;
        }
      }
      if (failure) throw failure;
    }
  };
  await progress(0);
  for (const [index, chunk] of chunks.entries()) {
    chunkNumber = index + 1;
    try {
      await run(chunk, 1);
      deferred.delete(chunkNumber);
    } catch (error) {
      if (
        error instanceof CheckpointPersistenceError ||
        error instanceof LocaleTranslationCancelled
      )
        throw error;
      deferred.set(chunkNumber, error);
    }
    currentTranslator = null;
    await progress(1);
  }
  // A permanently bad sentence must not prevent later parts of this language
  // from being translated. After those finish, give only the gaps one final
  // provider-chain pass (attempt 4), then report an honest incomplete result.
  if (deferred.size) {
    phase = 'retrying';
    for (const part of [...deferred.keys()]) {
      chunkNumber = part;
      try {
        await run(chunks[part - 1], 4);
        deferred.delete(part);
      } catch (error) {
        if (
          error instanceof CheckpointPersistenceError ||
          error instanceof LocaleTranslationCancelled
        )
          throw error;
        deferred.set(part, error);
      }
      currentTranslator = null;
      await progress(4);
    }
  }
  if (deferred.size) {
    phase = 'incomplete';
    await progress(4);
    const firstError = deferred.values().next().value;
    throw new Error(
      `locale incomplete: ${leaves.filter((leaf) => !has(leaf)).length} strings in parts ${[...deferred.keys()].join(', ')}; ${firstError instanceof Error ? firstError.message : String(firstError)}`,
    );
  }
  return {
    file: finish(rehydrateLocale(source, new Map(Object.entries(checkpoint.values)))),
    provider: checkpoint.provider ?? null,
    model: checkpoint.model ?? null,
    usage,
  };
}
