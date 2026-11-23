import { sourceTranslationTerms, requiredSourceTokens } from './translation-terms';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import packagedEnglishLocale from '../shared/en-locale.generated.json';

export type LocaleJson = Record<string, unknown>;

/**
 * Read the app's English UI locale file.
 *
 * The packaged copy (`en-locale.generated.json`, refreshed with
 * `npm run locale:sync`) is the source of truth: API releases ship only
 * `backend/dist`, so the repository path below is frozen at whatever version
 * the release directory happened to contain. Relying on it silently kept the
 * translation pipeline on an old 2826-string source while `en.json` had 3127.
 *
 * The file paths remain as a development fallback for checkouts where the
 * generated copy was not built/refreshed yet.
 */
export function readEnglishLocale(): LocaleJson {
  if (packagedEnglishLocale && typeof packagedEnglishLocale === 'object') {
    return packagedEnglishLocale as LocaleJson;
  }
  const candidates = [
    resolve(process.cwd(), '..', 'src/i18n/locales/en.json'),
    resolve(process.cwd(), 'src/i18n/locales/en.json'),
  ];
  for (const path of candidates) {
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as LocaleJson;
    } catch {
      // try the next candidate
    }
  }
  throw new Error('en.json not found (expected src/i18n/locales/en.json)');
}

export type LocaleLeaf = { path: string[]; value: string };

/**
 * All string leaves of a locale file, in document order. The translation
 * feed sends leaves keyed by their dot-joined path so the model can use the
 * key as disambiguation context (`book.title` is the booking screen title,
 * not a book); the response is rehydrated by path afterwards.
 */
export function flattenLocale(source: LocaleJson): LocaleLeaf[] {
  const leaves: LocaleLeaf[] = [];
  const walk = (node: LocaleJson, path: string[]) => {
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string') {
        leaves.push({ path: [...path, key], value });
      } else if (value && typeof value === 'object' && !Array.isArray(value)) {
        walk(value as LocaleJson, [...path, key]);
      }
    }
  };
  walk(source, []);
  return leaves;
}

/**
 * Top-level locale sections that are never machine-translated. Legal documents
 * stay authoritative in English; every runtime reader (app fallback chain and
 * the SSG export) already falls back to the bundled `en` resource for missing
 * keys, so shipping them in English inside a translated locale is a no-op.
 */
export const UNTRANSLATED_SECTIONS = new Set(['legal']);

/** True when a locale leaf belongs to the translation feed. */
export function isTranslatableLeaf(leaf: LocaleLeaf): boolean {
  return !UNTRANSLATED_SECTIONS.has(leaf.path[0]);
}

/**
 * Dot-joined path: the model-facing key of a locale string. Locale keys never
 * contain dots (guarded by a test), so the join is unambiguous.
 */
export function pathString(path: string[]): string {
  return path.join('.');
}

/** Model-facing payload of one chunk, keyed by path: `{"book.title": "Book"}`. */
export function localeChunkEntries(chunk: LocaleLeaf[]): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const leaf of chunk) entries[pathString(leaf.path)] = leaf.value;
  if (Object.keys(entries).length !== chunk.length) {
    throw new Error('locale chunk keys collide — a key contains a dot?');
  }
  return entries;
}

/** Group leaves into chunks bounded by their serialized keyed size. */
export function chunkLocaleLeaves(leaves: LocaleLeaf[], maxChars = 6000): LocaleLeaf[][] {
  const chunks: LocaleLeaf[][] = [];
  let current: LocaleLeaf[] = [];
  let size = 2; // '{}'
  for (const leaf of leaves) {
    // Entry as sent: "book.title":"Book",
    const entrySize =
      JSON.stringify(pathString(leaf.path)).length + JSON.stringify(leaf.value).length + 2;
    if (size + entrySize > maxChars && current.length > 0) {
      chunks.push(current);
      current = [];
      size = 2;
    }
    current.push(leaf);
    size += entrySize;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

export function pathKey(path: string[]): string {
  return JSON.stringify(path);
}

const PLACEHOLDER_RE = /\{\{[^{}]*\}\}/g;

/** Interpolation placeholders (`{{name}}`) of a locale string, in order. */
export function placeholderTokens(value: string): string[] {
  return value.match(PLACEHOLDER_RE) ?? [];
}

/**
 * True when `translated` keeps exactly the placeholders of `source` — no
 * rename, loss or duplication; position may follow the target language word
 * order. Whitespace inside the braces is ignored (i18next trims it too).
 */
export function placeholdersMatch(source: string, translated: string): boolean {
  const normalize = (token: string) => token.replace(/\s+/g, '');
  const expected = placeholderTokens(source).map(normalize).sort();
  const actual = placeholderTokens(translated).map(normalize).sort();
  return expected.length === actual.length && expected.every((token, i) => token === actual[i]);
}

/**
 * Scripts expected in the UI of each non-Latin-script locale (the seeds in
 * the `languages` table). Latin-script languages are absent: for them the
 * check below is a no-op.
 */
const LOCALE_SCRIPTS: Record<string, string[]> = {
  'zh-CN': ['Han'],
  hi: ['Devanagari'],
  mr: ['Devanagari'],
  ar: ['Arabic'],
  ur: ['Arabic'],
  fa: ['Arabic'],
  bn: ['Bengali'],
  ru: ['Cyrillic'],
  uk: ['Cyrillic'],
  ja: ['Han', 'Hiragana', 'Katakana'],
  ko: ['Hangul', 'Han'],
  th: ['Thai'],
  he: ['Hebrew'],
  ta: ['Tamil'],
  te: ['Telugu'],
  am: ['Ethiopic'],
  el: ['Greek'],
  hy: ['Armenian'],
};

/** Technical tokens that stay Latin in every locale (see the prompt). */
const ALLOWED_LATIN_WORDS = new Set([
  'ai',
  'api',
  'apis',
  'csv',
  'email',
  'fifo',
  'faq',
  'gps',
  'hh',
  'id',
  'km',
  'mb',
  'mm',
  'qr',
  'rsvp',
  'seo',
  'ui',
  'url',
  'dd',
  'yyyy',
  // Units, providers and service names observed in production locale jobs
  // (2026-11): every provider correctly keeps these Latin, so the guard must
  // not fail the whole locale over them.
  'gb',
  'kb',
  'cpu',
  'vcpu',
  'vps',
  'usd',
  'io',
  'ipwho',
  'github',
  'servitro',
  'supabase',
  'resend',
  'expo',
  'ios',
  'android',
  'healthchecks',
  'nominatim',
  'restic',
]);

const LATIN_WORD_RE = /\p{Script=Latin}[\p{Script=Latin}\p{M}'’]*/gu;

/** Latin words in a non-Latin translation, ignoring tokens that may stay. */
function latinLeakWords(value: string, source = ''): string[] {
  // A language-code example is data, not an untranslated word ("code, e.g. hy").
  // Require explicit source context rather than allowing every short Latin word.
  const codes = new Set(
    [...source.matchAll(/\be\.g\.\s*([a-z]{2,3}(?:-[A-Za-z]{2,4})?)\b/g)].flatMap((match) =>
      match[1].toLowerCase().split('-'),
    ),
  );
  for (const term of sourceTranslationTerms(source)) codes.add(term);
  // Provider names in the English source are product names, not translation
  // failures. Do not allow arbitrary Latin words just because they occur there.
  for (const match of source.matchAll(/\b(?:Google|Azure|Pro|Premium|Business|Personal)\b/g))
    codes.add(match[0].toLowerCase());
  // "What-if" is the name of the comparison mode, not untranslated prose.
  if (/\bWhat-if\b/i.test(source)) {
    codes.add('what');
    codes.add('if');
  }
  // Brand passthrough: a source token written in camelCase/PascalCase or as a
  // short ALL-CAPS acronym is a brand/unit the translation may keep verbatim
  // (GitHub, OpenStreetMap, vCPU, GB, USD). Ordinary Capitalized sentence
  // words (Open, Sign, Use) and lowercase prose (in, create, settings) stay
  // flagged — brands are Capitalized mid-sentence or acronym-shaped, English
  // prose is not. Observed prod failures (zh-CN 2026-11-10, 21-23 attempts
  // across every provider) are covered by this plus the static allowlist.
  for (const match of source.matchAll(LATIN_WORD_RE)) {
    const word = match[0];
    if (word.length < 2) continue;
    if (/[A-Z]/.test(word.slice(1)) || /^[A-Z]{2,5}$/.test(word)) {
      codes.add(word.toLowerCase());
    }
  }
  const stripped = value
    .replace(/\battnd\.io\b/gi, ' ')
    .replace(PLACEHOLDER_RE, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, ' ');
  return (stripped.match(LATIN_WORD_RE) ?? [])
    .map((word) => word.toLowerCase())
    .filter((word) => word.length >= 2 && !ALLOWED_LATIN_WORDS.has(word) && !codes.has(word));
}

/**
 * Script sanity of a translated value for its locale: `null` when written in
 * the locale's expected script(s) (Latin is always allowed for brand and
 * technical tokens), otherwise a short reason. Latin-script and unknown
 * locales pass. Mirrors `placeholdersMatch`: a mixed-script value or an
 * untranslated English word fails the locale instead of shipping.
 */
export function scriptIssue(value: string, locale: string, source = ''): string | null {
  for (const token of requiredSourceTokens(source)) {
    if (!new RegExp(`(?<![A-Za-z0-9_-])${token}(?![A-Za-z0-9_-])`).test(value))
      return `changed confirmation token: ${token}`;
  }
  const scripts = LOCALE_SCRIPTS[locale];
  if (!scripts) return null;
  const allowedChar = new RegExp(
    `^[\\p{Script=Common}\\p{Script=Inherited}\\p{Script=Latin}${scripts
      .map((script) => `\\p{Script=${script}}`)
      .join('')}]$`,
    'u',
  );
  for (const char of value) {
    if (!allowedChar.test(char)) return `unexpected script character "${char}"`;
  }
  const leaked = latinLeakWords(value, source);
  if (leaked.length > 0) {
    return `untranslated Latin words: ${leaked.slice(0, 3).join(', ')}`;
  }
  return null;
}

/**
 * True when a "translation" is essentially the English source echoed back.
 * `scriptIssue` only covers non-Latin locales, so a provider that returns its
 * input unchanged would otherwise be saved and published as a valid Latin
 * locale — the UI then renders in English. Short strings (numbers, "OK") are
 * ignored; a locale is rejected when at least half of its translatable strings
 * are byte-identical to English.
 */
export function sourceEchoIssue(source: LocaleJson, translated: LocaleJson): string | null {
  const values = new Map(
    flattenLocale(translated).map((leaf) => [pathString(leaf.path), leaf.value]),
  );
  let compared = 0;
  let identical = 0;
  for (const leaf of flattenLocale(source)) {
    if (!isTranslatableLeaf(leaf)) continue;
    if ((leaf.value.match(/\p{L}/gu) ?? []).length < 2) continue;
    const value = values.get(pathString(leaf.path));
    if (value === undefined) continue;
    compared++;
    if (value === leaf.value) identical++;
  }
  if (compared < 10) return null;
  const ratio = identical / compared;
  return ratio >= 0.5 ? `${Math.round(ratio * 100)}% of strings are identical to English` : null;
}

/** Rebuild a locale file from the source plus translated values by path. */
export function rehydrateLocale(source: LocaleJson, translations: Map<string, string>): LocaleJson {
  const clone = structuredClone(source);
  const apply = (node: LocaleJson, path: string[]) => {
    for (const [key, value] of Object.entries(node)) {
      const next = [...path, key];
      if (typeof value === 'string') {
        const translated = translations.get(pathKey(next));
        if (translated !== undefined) node[key] = translated;
      } else if (value && typeof value === 'object' && !Array.isArray(value)) {
        apply(node[key] as LocaleJson, next);
      }
    }
  };
  apply(clone, []);
  return clone;
}

/** Sparse drafts deliberately omit gaps so i18next can use English fallback. */
export function partialLocale(source: LocaleJson, translations: Map<string, string>): LocaleJson {
  const visit = (node: LocaleJson, path: string[]): LocaleJson => {
    const result: LocaleJson = {};
    for (const [key, value] of Object.entries(node)) {
      const next = [...path, key];
      if (typeof value === 'string') {
        const translated = translations.get(pathKey(next));
        if (translated !== undefined) result[key] = translated;
      } else if (value && typeof value === 'object' && !Array.isArray(value)) {
        const child = visit(value as LocaleJson, next);
        if (Object.keys(child).length) result[key] = child;
      }
    }
    return result;
  };
  return visit(source, []);
}
