import type { FastifyBaseLogger } from 'fastify';

import { config } from '../config';
import { aiChat, type AiChatResult } from './ai';
import {
  LOCALE_REPAIR_PROMPT_VERSION,
  type LocaleRepairCategory,
} from './aiPurposes';
import { translateTexts, type TextTranslationResult } from './textTranslate';
import {
  chunkLocaleLeaves,
  flattenLocale,
  isTranslatableLeaf,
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
export type LocaleKeyFailure = {
  category: LocaleRepairCategory;
  issue: string;
  previous?: string;
  attempts: number;
  providers: { provider: string; model: string | null }[];
  promptVersion: number;
  updatedAt: string;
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
  failures?: Record<string, LocaleKeyFailure>;
  lastFailure?: { provider: string; model: string; reason: string };
  updatedAt?: string;
  phase: 'translating' | 'retrying' | 'incomplete';
};
export type LocaleCheckpoint = {
  values: Record<string, string>;
  failures?: Record<string, LocaleKeyFailure>;
  chunkMaxChars?: number;
  provider?: string | null;
  model?: string | null;
  textFallback?: Record<string, string>;
  lastTranslator?: LocaleTranslator;
  deferredChunks?: number[];
  /** Keys accepted by latin-leak consensus; keeps the resume-time guard from
   *  re-dropping them (they intentionally fail the heuristic script check). */
  latinConsensus?: string[];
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

/** A first-pass language validation failure waits for the final repair pass. */
class LocaleRepairDeferredError extends Error {}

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
  const leaves = flattenLocale(source).filter(isTranslatableLeaf);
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
  const clearFailure = (leaf: LocaleLeaf) => {
    delete checkpoint.failures?.[pathString(leaf.path)];
  };
  const rememberFailure = (
    leaf: LocaleLeaf,
    issue: string,
    previous: string | undefined,
    provider: string,
    model: string | null,
  ) => {
    const key = pathString(leaf.path);
    const existing = checkpoint.failures?.[key];
    const category: LocaleRepairCategory = issue.startsWith('changed placeholders')
      ? 'placeholders'
      : issue.startsWith('changed confirmation token')
        ? 'confirmation_token'
        : issue.startsWith('untranslated Latin words')
          ? 'untranslated'
          : issue === 'empty translation'
            ? 'empty'
            : issue === 'missing translation'
              ? 'missing'
              : 'script';
    const providers = [...(existing?.providers ?? [])];
    if (!providers.some((item) => item.provider === provider && item.model === model))
      providers.push({ provider, model });
    checkpoint.failures ??= {};
    checkpoint.failures[key] = {
      category,
      issue,
      ...(previous !== undefined ? { previous } : {}),
      attempts: (existing?.attempts ?? 0) + 1,
      providers: providers.slice(-10),
      promptVersion: LOCALE_REPAIR_PROMPT_VERSION,
      updatedAt: new Date().toISOString(),
    };
  };
  // Latin-leak consensus: the static allowlist can never know every brand or
  // product term, so when independent providers keep the same Latin token it
  // is a deliberate passthrough, not an untranslated word. Accept a candidate
  // once the same key + leaked-token fingerprint is rejected by >=2 distinct
  // providers across >=3 attempts. Only this failure class is negotiable —
  // placeholders, empty values and unexpected scripts stay hard fails.
  const LATIN_LEAK_PREFIX = 'untranslated Latin words';
  const latinConsensus = new Map<string, { providers: Set<string>; attempts: number }>();
  const latinLeakConsensusReached = (
    leaf: LocaleLeaf,
    issue: string,
    provider: string,
    model: string | null,
  ): boolean => {
    if (!issue.startsWith(LATIN_LEAK_PREFIX)) return false;
    const fingerprint = `${pathString(leaf.path)}|${issue.slice(LATIN_LEAK_PREFIX.length).trim()}`;
    const entry = latinConsensus.get(fingerprint) ?? { providers: new Set(), attempts: 0 };
    entry.attempts += 1;
    entry.providers.add(`${provider}:${model ?? ''}`);
    latinConsensus.set(fingerprint, entry);
    return entry.attempts >= 3 && entry.providers.size >= 2;
  };
  const rememberLatinConsensus = (leaf: LocaleLeaf) => {
    const key = pathString(leaf.path);
    checkpoint.latinConsensus ??= [];
    if (!checkpoint.latinConsensus.includes(key)) checkpoint.latinConsensus.push(key);
  };
  // A checkpoint never bypasses the same guards applied to fresh provider
  // output — except keys already accepted by latin-leak consensus: they fail
  // the heuristic by definition and must survive a resume.
  const consensusKeys = new Set(checkpoint.latinConsensus ?? []);
  for (const leaf of leaves) {
    const value = checkpoint.values[pathKey(leaf.path)];
    if (
      typeof value === 'string' &&
      !consensusKeys.has(pathKey(leaf.path)) &&
      (!placeholdersMatch(leaf.value, value) || scriptIssue(value, locale, leaf.value))
    )
      delete checkpoint.values[pathKey(leaf.path)];
    if (has(leaf)) clearFailure(leaf);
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
          if (!has(leaf) && cached.has(key)) {
            checkpoint.values[key] = cached.get(key)!;
            clearFailure(leaf);
          }
        }
      } catch (error) {
        log?.warn({ err: error }, 'locale cache load failed');
      }
    }
    const pending = leaves.filter((leaf) => !has(leaf));
    let textAttempt = 1;
    let textPhase: LocaleChunkProgress['phase'] = 'translating';
    const textProgress = () =>
      saveProgress({
        chunksDone: leaves.every(has) ? 1 : 0,
        chunksTotal: 1,
        stringsDone: leaves.filter(has).length,
        stringsTotal: leaves.length,
        attempt: textAttempt,
        fallbackStrings: 0,
        currentTranslator,
        lastTranslator,
        deferredChunks: [],
        deferredStrings: leaves.filter((leaf) => !has(leaf)).length,
        failures: checkpoint.failures,
        phase: textPhase,
        updatedAt: new Date().toISOString(),
      });
    const runTextBatch = async (batch: LocaleLeaf[]) => {
      await ensureNotStopped();
      let activeBatch = batch.filter((leaf) => !has(leaf));
      if (!activeBatch.length) return;
      const validateText = async (translated: TextTranslationResult) => {
        if (activeBatch.every(has)) return;
        if (translated.values.length !== activeBatch.length)
          throw new Error('translation count mismatch');
        const entries: { key: string; source: string; translated: string }[] = [];
        const invalid: string[] = [];
        activeBatch.forEach((leaf, index) => {
          if (has(leaf)) return;
          const value = translated.values[index];
          const issue = !placeholdersMatch(leaf.value, value)
            ? 'changed placeholders'
            : leaf.value.trim() && !value.trim()
              ? 'empty translation'
              : scriptIssue(value, locale, leaf.value);
          if (issue) {
            if (latinLeakConsensusReached(leaf, issue, translated.provider, translated.model)) {
              log?.info(
                { locale, key: pathString(leaf.path), issue },
                'latin consensus accept',
              );
              rememberLatinConsensus(leaf);
            } else {
              rememberFailure(leaf, issue, value, translated.provider, translated.model);
              invalid.push(`${pathString(leaf.path)}: ${issue}`);
              return;
            }
          }
          checkpoint.values[pathKey(leaf.path)] = value;
          clearFailure(leaf);
          entries.push({ key: pathString(leaf.path), source: leaf.value, translated: value });
        });
        if (entries.length) {
          lastTranslator = {
            provider: translated.provider,
            model: translated.model,
            locale,
            chunk: 1,
            attempt: textAttempt,
          };
          checkpoint.lastTranslator = lastTranslator;
        }
        if (cache && entries.length) {
          try {
            await cache.save(locale, entries, translated.provider, translated.model);
          } catch (error) {
            log?.warn({ err: error }, 'locale cache save failed');
          }
        }
        await textProgress();
        log?.info(
          {
            locale,
            provider: translated.provider,
            requested: activeBatch.length,
            accepted: entries.length,
            rejected: invalid.length,
          },
          'locale response validated',
        );
        if (invalid.length)
          throw new Error(`invalid translations: ${invalid.slice(0, 5).join('; ')}`);
      };
      const translated = await translateTexts(
        activeBatch.map((leaf) => leaf.value),
        'en',
        locale,
        log,
        async (provider) => {
          currentTranslator = {
            provider,
            model: 'translate-api',
            locale,
            chunk: 1,
            attempt: textAttempt,
          };
          await textProgress();
        },
        ensureNotStopped,
        {
          inputForAttempt: () => {
            activeBatch = batch.filter((leaf) => !has(leaf));
            return activeBatch.map((leaf) => leaf.value);
          },
          validate: validateText,
          shouldFallback: (error) =>
            !(
              error instanceof CheckpointPersistenceError ||
              error instanceof LocaleTranslationCancelled
            ),
        },
      );
      if (!translated) throw new Error('no text translation provider configured');
      // Guard custom/mock providers that do not invoke the validation hook.
      await validateText(translated);
    };
    let textFailure: unknown;
    for (const batch of chunkLocaleLeaves(pending, 6000)) {
      try {
        await runTextBatch(batch);
      } catch (error) {
        if (
          error instanceof CheckpointPersistenceError ||
          error instanceof LocaleTranslationCancelled
        )
          throw error;
        textFailure ??= error;
      }
      currentTranslator = null;
    }
    if (leaves.some((leaf) => !has(leaf))) {
      textPhase = 'incomplete';
      await textProgress();
      const details = Object.entries(checkpoint.failures ?? {})
        .slice(0, 5)
        .map(([key, failure]) => `${key}: ${failure.issue}`)
        .join('; ');
      throw new Error(
        `locale incomplete: ${leaves.filter((leaf) => !has(leaf)).length} strings; ${details || (textFailure instanceof Error ? textFailure.message : String(textFailure))}`,
      );
    }
    if (!lastTranslator) {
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
        if (!has(leaf) && cached.has(key)) {
          checkpoint.values[key] = cached.get(key)!;
          clearFailure(leaf);
        }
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
      failures: checkpoint.failures,
      phase,
      lastFailure,
      updatedAt: new Date().toISOString(),
    });
  };
  let lastFailure: LocaleChunkProgress['lastFailure'];
  const rejectionCounts = new Map<string, number>();
  const exhausted = new Set<string>();
  const repairs: Record<
    string,
    { previous?: string; issue: string; category: LocaleRepairCategory }
  > = Object.fromEntries(
    Object.entries(checkpoint.failures ?? {}).map(([key, failure]) => [
      key,
      {
        previous: failure.previous,
        issue: failure.issue,
        category: failure.category,
      },
    ]),
  );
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
      if (pending.every(has)) return;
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
          if (
            typeof value === 'string' &&
            latinLeakConsensusReached(leaf, issue, result.provider, result.model)
          ) {
            log?.info({ locale, key, issue }, 'latin consensus accept');
            rememberLatinConsensus(leaf);
            checkpoint.values[pathKey(leaf.path)] = value;
            clearFailure(leaf);
            delete repairs[key];
            accepted.push(leaf);
            changed = true;
            continue;
          }
          const fingerprint = `${key}:${issue}`;
          const count = (rejectionCounts.get(fingerprint) ?? 0) + 1;
          rejectionCounts.set(fingerprint, count);
          if (count >= 3) exhausted.add(key);
          const previous = typeof value === 'string' ? value : undefined;
          rememberFailure(leaf, issue, previous, result.provider, result.model);
          repairs[key] = {
            previous,
            issue,
            category: checkpoint.failures![key].category,
          };
          errors.push(`${key}: ${issue}`);
        } else {
          checkpoint.values[pathKey(leaf.path)] = value as string;
          clearFailure(leaf);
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
      if (!changed && errors.length) await progress(attempt);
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
      if (errors.length) {
        const message = `invalid translations: ${errors.slice(0, 5).join('; ')}`;
        throw attempt === 1 ? new LocaleRepairDeferredError(message) : new Error(message);
      }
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
            error instanceof LocaleTranslationCancelled ||
            error instanceof LocaleRepairDeferredError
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
      // First-pass failures wait for the shared repair pass instead of blocking
      // this chunk with repeated provider calls while later strings stay idle.
      if (attempt === 1) throw error;
      if (
        attempt >= 3 ||
        repeated ||
        (error instanceof Error && error.name === 'AiProvidersCoolingDown')
      ) {
        // Last resort after the final AI-chain pass. Later chunks still start
        // with AI; one bad sentence never changes engines for the locale.
        try {
          let activeRemaining = remaining;
          const validateFallback = async (result: TextTranslationResult) => {
            if (activeRemaining.every(has)) return;
            if (result.values.length !== activeRemaining.length)
              throw new Error('fallback translation count mismatch');
            try {
              await validate({
                json: Object.fromEntries(
                  activeRemaining.map((leaf, index) => [
                    pathString(leaf.path),
                    result.values[index],
                  ]),
                ),
                provider: result.provider,
                model: result.model,
                usage: null,
                text: '',
              });
            } finally {
              checkpoint.textFallback ??= {};
              for (const leaf of activeRemaining)
                if (has(leaf)) checkpoint.textFallback[pathKey(leaf.path)] = result.provider;
              await progress(attempt);
            }
          };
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
            {
              inputForAttempt: () => {
                activeRemaining = remaining.filter((leaf) => !has(leaf));
                return activeRemaining.map((leaf) => leaf.value);
              },
              validate: validateFallback,
              shouldFallback: (error) =>
                !(
                  error instanceof CheckpointPersistenceError ||
                  error instanceof LocaleTranslationCancelled
                ),
            },
          );
          if (!fallback) throw error;
          await validateFallback(fallback);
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
    // Resuming a nearly finished locale must reach its gaps immediately. The
    // initial progress write already includes these accepted chunks; persisting
    // each again rewrites every language's checkpoint without changing values.
    // A chunk deferred by an earlier run also waits for the final pass below.
    if (chunk.every(has)) {
      deferred.delete(chunkNumber);
      continue;
    }
    if (deferred.has(chunkNumber)) continue;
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
