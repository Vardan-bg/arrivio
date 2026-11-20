import { createHash } from 'node:crypto';

import { sql } from '../db';
import { pathKey, pathString, placeholdersMatch, scriptIssue, type LocaleLeaf } from './translate';

export type LocaleCacheEntry = {
  key: string;
  source: string;
  translated: string;
};

const sourceHash = (text: string) => createHash('sha256').update(text).digest('hex');

/** Same guards as fresh provider output; exported for unit coverage. */
export function isUsableCachedTranslation(
  source: string,
  translated: string,
  locale: string,
  options: { skipScriptCheck?: boolean } = {},
): boolean {
  return (
    (!source.trim() || Boolean(translated.trim())) &&
    placeholdersMatch(source, translated) &&
    (options.skipScriptCheck === true || !scriptIssue(translated, locale, source))
  );
}

/**
 * Load the validated translations cached for these exact source strings.
 *
 * The key includes the dot-path context and a hash of the source text, so a
 * changed source or a different usage of the same word misses the cache. Cached
 * values are re-checked against the same placeholder/script guards as fresh
 * provider output; a stale or corrupted entry is ignored instead of returned.
 * Rows with provider 'manual' skip only the script check: the admin already
 * reviewed that value (the entry route lets them override the heuristic), and
 * re-failing it here would silently undo the fix on the next generation.
 */
export async function loadLocaleTranslationCache(
  locale: string,
  leaves: LocaleLeaf[],
): Promise<Map<string, string>> {
  const translations = new Map<string, string>();
  if (leaves.length === 0) return translations;

  // Filter by the requested keys — a full per-locale read returns every cached
  // string (~650 KB) even for a single chunk and was repeated per chunk.
  const keys = [...new Set(leaves.map((leaf) => pathString(leaf.path)))];
  const rows: {
    context_key: string;
    source_hash: string;
    translated_text: string;
    provider: string | null;
  }[] = [];
  for (let index = 0; index < keys.length; index += 500) {
    const batch = keys.slice(index, index + 500);
    rows.push(
      ...(await sql<
        {
          context_key: string;
          source_hash: string;
          translated_text: string;
          provider: string | null;
        }[]
      >`
        select context_key, source_hash, translated_text, provider
        from locale_translation_cache
        where locale = ${locale} and context_key in ${sql(batch)}`),
    );
  }
  const byKey = new Map(
    rows.map((row) => [
      `${row.context_key} ${row.source_hash}`,
      { translated: row.translated_text, provider: row.provider },
    ]),
  );

  for (const leaf of leaves) {
    const key = pathString(leaf.path);
    const cached = byKey.get(`${key} ${sourceHash(leaf.value)}`);
    if (
      typeof cached?.translated === 'string' &&
      isUsableCachedTranslation(leaf.value, cached.translated, locale, {
        skipScriptCheck: cached.provider === 'manual',
      })
    ) {
      translations.set(pathKey(leaf.path), cached.translated);
    }
  }
  return translations;
}

/**
 * Drop cached translations for the given context keys of one locale — every
 * source_hash variant, so a manually pinned string that was un-fixed cannot
 * be resurrected by the next generation.
 */
export async function deleteLocaleTranslationCache(
  locale: string,
  contextKey: string,
): Promise<void> {
  await sql`
    delete from locale_translation_cache
    where locale = ${locale} and context_key = ${contextKey}`;
}

/**
 * Upsert freshly validated translations. Empty strings are never cached; the
 * caller decides which entries passed validation. Batches keep parameter counts
 * well below PostgreSQL's limit for a full locale file.
 */
export async function saveLocaleTranslationCache(
  locale: string,
  entries: LocaleCacheEntry[],
  provider: string | null,
  model: string | null,
): Promise<void> {
  const rows = entries
    .filter((entry) => entry.source.trim() !== '' && entry.translated.trim() !== '')
    .map((entry) => ({
      locale,
      context_key: entry.key,
      source_hash: sourceHash(entry.source),
      source_text: entry.source,
      translated_text: entry.translated,
      provider,
      model,
    }));
  if (rows.length === 0) return;

  for (let index = 0; index < rows.length; index += 200) {
    const batch = rows.slice(index, index + 200);
    await sql`
      insert into locale_translation_cache ${sql(
        batch,
        'locale',
        'context_key',
        'source_hash',
        'source_text',
        'translated_text',
        'provider',
        'model',
      )}
      on conflict (locale, context_key, source_hash) do update set
        source_text = excluded.source_text,
        translated_text = excluded.translated_text,
        provider = excluded.provider,
        model = excluded.model,
        updated_at = now()`;
  }
}
