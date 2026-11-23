import { createHash } from 'node:crypto';

import { sql } from '../db';
import { uploadPublicObject } from './storage';
import {
  flattenLocale,
  isTranslatableLeaf,
  pathKey,
  readEnglishLocale,
  type LocaleJson,
} from './translate';

export const LOCALES_BUCKET = 'locales';
/** Versioned files never change → cache forever. */
const IMMUTABLE = 'public, max-age=31536000, immutable';
/** The manifest must be re-read so new versions are seen. */
const SHORT = 'public, max-age=60';

export function hashJson(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
}

/**
 * Source-language keys the translation feed carries (everything except the
 * untranslated `legal` section). Used to count a stored draft's coverage
 * without re-reading every locale's JSON in the admin list.
 */
const SOURCE_TRANSLATABLE_KEYS = new Set(
  flattenLocale(readEnglishLocale())
    .filter(isTranslatableLeaf)
    .map((leaf) => pathKey(leaf.path)),
);

/**
 * Translated leaves in a stored draft: source keys present as strings. Only
 * the translation worker and the manual fix editor write drafts, so "source
 * key present" is the same number the Fix dialog's `coverageOf` computes.
 * Stored on write so the admin list never has to read `data` again.
 */
export function countTranslatedLeaves(data: unknown): number {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 0;
  return flattenLocale(data as LocaleJson).filter((leaf) =>
    SOURCE_TRANSLATABLE_KEYS.has(pathKey(leaf.path)),
  ).length;
}

/**
 * Save a generated locale JSON as the PG draft source. Never publishes — the
 * row lands as "generated, not published" (`published_version` stays behind
 * `version`), so a translation job is safe to save before anyone reviews it.
 */
export async function saveLanguageResource(
  code: string,
  data: unknown,
  updatedBy: string | null,
): Promise<string> {
  const version = hashJson(data);
  await sql`
    insert into language_resources (code, data, version, translated_count, updated_by, updated_at)
    values (${code}, ${sql.json(data as never)}, ${version}, ${countTranslatedLeaves(data)},
            ${updatedBy}, now())
    on conflict (code) do update set
      data = excluded.data, version = excluded.version,
      translated_count = excluded.translated_count,
      updated_by = excluded.updated_by, updated_at = now()`;
  return version;
}

type ResourceRow = { code: string; data: unknown; version: string };

type Manifest = {
  version: string;
  generatedAt: string;
  languages: Record<string, { version: string; file: string }>;
};

/**
 * Build the manifest from the PG source of truth (never from Storage), but
 * only from rows whose draft version is actually published: a freshly
 * generated draft has no uploaded file, and listing it would make the app
 * fetch a 404 and fall back to English.
 */
async function buildManifest(): Promise<Manifest> {
  const rows = await sql<Pick<ResourceRow, 'code' | 'version'>[]>`
    select r.code, r.version
    from language_resources r
    join languages l on l.code = r.code
    where r.published_version = r.version and l.enabled
    order by r.code`;
  const languages: Manifest['languages'] = {};
  for (const r of rows) {
    languages[r.code] = { version: r.version, file: `${r.code}.${r.version}.json` };
  }
  return { version: hashJson(languages), generatedAt: new Date().toISOString(), languages };
}

async function uploadResource(row: ResourceRow): Promise<void> {
  await uploadPublicObject(
    LOCALES_BUCKET,
    `${row.code}.${row.version}.json`,
    JSON.stringify(row.data),
    {
      contentType: 'application/json',
      cacheControl: IMMUTABLE,
    },
  );
}

async function uploadManifest(manifest: Manifest): Promise<void> {
  await uploadPublicObject(LOCALES_BUCKET, 'manifest.json', JSON.stringify(manifest), {
    contentType: 'application/json',
    cacheControl: SHORT,
  });
}

/** Publish one language's versioned file, then refresh the manifest. */
export async function publishLanguage(code: string): Promise<void> {
  const [row] = await sql<ResourceRow[]>`
    select r.code, r.data, r.version
    from language_resources r
    join languages l on l.code = r.code
    where r.code = ${code} and l.enabled`;
  if (!row) throw new Error(`no enabled stored resources for ${code}`);
  await uploadResource(row);
  // Mark first: the manifest is built from published rows only, so this row
  // must be marked before it can appear in it.
  await markPublished([code]);
  await uploadManifest(await buildManifest());
}

/** Republish every stored language + the manifest (or just the given codes). */
export async function publishAll(codes?: string[]): Promise<string[]> {
  const rows = await sql<ResourceRow[]>`
    select r.code, r.data, r.version
    from language_resources r
    join languages l on l.code = r.code
    where l.enabled
    order by r.code`;
  const targets = codes ? rows.filter((row) => codes.includes(row.code)) : rows;
  for (const row of targets) await uploadResource(row);
  await markPublished(targets.map((row) => row.code));
  await uploadManifest(await buildManifest());
  return targets.map((r) => r.code);
}

/**
 * Re-upload the manifest from the currently published rows — no versioned
 * files change. Used after restoring stored rows (tests, recovery) so the
 * manifest points back at what the rows say is live.
 */
export async function refreshManifest(): Promise<void> {
  await uploadManifest(await buildManifest());
}

/** Remove a language from the live manifest; the versioned file stays stored. */
export async function unpublishLanguage(code: string): Promise<void> {
  const rows = await sql`
    update language_resources
    set published_version = null, published_at = null
    where code = ${code}
    returning code`;
  if (!rows[0]) throw new Error(`no stored resources for ${code}`);
  await uploadManifest(await buildManifest());
}

/** Records that the stored draft version is now live in Storage. */
async function markPublished(codes: string[]): Promise<void> {
  if (codes.length === 0) return;
  await sql`
    update language_resources
    set published_version = version, published_at = now()
    where code in ${sql(codes)}`;
}

export type LanguageResourceMeta = {
  code: string;
  version: string;
  updatedAt: Date;
  publishedVersion: string | null;
  publishedAt: Date | null;
  translated: number;
  total: number;
};

/** Draft state for the admin panel — the stored count, never the draft JSON. */
export async function listLanguageResources(): Promise<LanguageResourceMeta[]> {
  const rows = await sql<Omit<LanguageResourceMeta, 'total'>[]>`
    select code, translated_count as "translated", version, updated_at as "updatedAt",
           published_version as "publishedVersion", published_at as "publishedAt"
    from language_resources order by code`;
  const total = SOURCE_TRANSLATABLE_KEYS.size;
  return rows.map((row) => ({ ...row, total }));
}

export async function getLanguageResource(code: string): Promise<{
  code: string;
  version: string;
  data: unknown;
  publishedVersion: string | null;
  publishedAt: Date | null;
} | null> {
  const [row] = await sql<
    {
      code: string;
      version: string;
      data: unknown;
      publishedVersion: string | null;
      publishedAt: Date | null;
    }[]
  >`select code, version, data, published_version as "publishedVersion",
           published_at as "publishedAt"
    from language_resources where code = ${code}`;
  return row ?? null;
}
