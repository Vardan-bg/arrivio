import { createHash } from 'node:crypto';

import { sql } from '../db';

/**
 * Translatable entity content: the fields every `*_translations` row stores,
 * the canonical source shape, and the AI/manual lifecycle state derived from
 * the per-row markers. Used by both the translation routes and the AI job
 * worker so save-time and translate-time agree on what "changed" means.
 */

export const TRANSLATION_FIELDS = [
  'name',
  'description',
  'address',
  'city',
  'state_region',
  'postcode',
  'country',
  'country_code',
] as const;

export type TranslationField = (typeof TRANSLATION_FIELDS)[number];
/** Language-independent codes/identifiers: the text-translation APIs carry
 *  these through untranslated (mirrors the entity AI prompt's "keep ISO codes"). */
export const UNTRANSLATED_FIELDS: TranslationField[] = ['postcode', 'country_code'];
export type EntityContent = Record<TranslationField, string>;
export type EntityKind = 'org' | 'queue';

export type TranslationStatus = 'ai' | 'ai_outdated' | 'manual' | 'manual_outdated' | 'empty';

export type TranslationRowData = Record<TranslationField, string | null> & {
  ai_translated_at: Date | string | null;
  ai_content_hash: string | null;
  manual_edited_at: Date | string | null;
  field_hashes: Record<string, string> | null;
};

export type CanonicalData = {
  defaultLocale: string;
  content: EntityContent;
  latitude: number | null;
  longitude: number | null;
};

const TABLES: Record<EntityKind, { table: string; idColumn: string; parent: string }> = {
  org: { table: 'organization_translations', idColumn: 'organization_id', parent: 'organizations' },
  queue: { table: 'queue_translations', idColumn: 'queue_id', parent: 'queues' },
};

/** Canonical parent table for an entity kind (rows hold the source content). */
export function entityTable(kind: EntityKind): string {
  return TABLES[kind].parent;
}

export function hashValue(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}

export function emptyContent(): EntityContent {
  const content = {} as EntityContent;
  for (const field of TRANSLATION_FIELDS) content[field] = '';
  return content;
}

/** Coerce a raw field map (DB row / request body) into string content. */
export function normalizeContent(raw: Partial<Record<TranslationField, unknown>>): EntityContent {
  const content = {} as EntityContent;
  for (const field of TRANSLATION_FIELDS) {
    const value = raw[field];
    content[field] = typeof value === 'string' ? value : value == null ? '' : String(value);
  }
  return content;
}

/** Strict coercion of an AI response object into content; rejects non-text. */
export function contentFromAi(raw: unknown): EntityContent {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('ai response is not a JSON object');
  }
  const record = raw as Record<string, unknown>;
  const content = {} as EntityContent;
  for (const field of TRANSLATION_FIELDS) {
    const value = record[field];
    if (value == null) content[field] = '';
    else if (typeof value === 'string') content[field] = value;
    else if (typeof value === 'number' || typeof value === 'boolean')
      content[field] = String(value);
    else throw new Error(`ai response field "${field}" is not text`);
  }
  return content;
}

export function contentHash(content: EntityContent): string {
  return hashValue(TRANSLATION_FIELDS.map((field) => content[field]).join('\u0000'));
}

/** Hash of every canonical source value at AI translation time. */
export function sourceHashes(canonical: EntityContent): Record<TranslationField, string> {
  const hashes = {} as Record<TranslationField, string>;
  for (const field of TRANSLATION_FIELDS) hashes[field] = hashValue(canonical[field]);
  return hashes;
}

export function hasAnyContent(content: EntityContent): boolean {
  return TRANSLATION_FIELDS.some((field) => content[field] !== '');
}

/**
 * Lifecycle state of one translation row:
 *  - `empty`            row exists but has no text
 *  - `manual`           content differs from the AI output (or predates AI)
 *  - `ai`               content is exactly what AI produced
 *  - `*_outdated`       a canonical source field changed after the AI snapshot
 */
export function translationStatus(
  row: TranslationRowData,
  canonical: EntityContent,
): { status: TranslationStatus; stale_fields: TranslationField[] } {
  const content = normalizeContent(row);
  if (!hasAnyContent(content)) return { status: 'empty', stale_fields: [] };
  if (!row.ai_translated_at) return { status: 'manual', stale_fields: [] };
  const stale = TRANSLATION_FIELDS.filter(
    (field) => (row.field_hashes ?? {})[field] !== hashValue(canonical[field]),
  );
  const base = contentHash(content) === row.ai_content_hash ? 'ai' : 'manual';
  return {
    status: `${base}${stale.length ? '_outdated' : ''}` as TranslationStatus,
    stale_fields: stale,
  };
}

/** True when the row holds content a re-translate would overwrite. */
export function isManuallyEdited(row: TranslationRowData): boolean {
  const content = normalizeContent(row);
  if (!hasAnyContent(content)) return false;
  if (!row.ai_translated_at) return true;
  return contentHash(content) !== row.ai_content_hash;
}

export async function loadCanonical(kind: EntityKind, id: string): Promise<CanonicalData | null> {
  const [row] = await sql<
    {
      default_locale: string;
      name: string | null;
      description: string | null;
      address: string | null;
      city: string | null;
      state_region: string | null;
      postcode: string | null;
      country: string | null;
      country_code: string | null;
      latitude: string | number | null;
      longitude: string | number | null;
    }[]
  >`select default_locale, name, description, address, city, state_region, postcode, country,
           country_code, latitude, longitude
    from ${sql(TABLES[kind].parent)} where id = ${id}`;
  if (!row) return null;
  return {
    defaultLocale: row.default_locale,
    content: normalizeContent(row),
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
  };
}

export async function loadTranslationRow(
  kind: EntityKind,
  id: string,
  locale: string,
): Promise<TranslationRowData | null> {
  const { table, idColumn } = TABLES[kind];
  const [row] = await sql<TranslationRowData[]>`
    select name, description, address, city, state_region, postcode, country, country_code,
           ai_translated_at, ai_content_hash, manual_edited_at, field_hashes
    from ${sql(table)}
    where ${sql(idColumn)} = ${id} and locale = ${locale}`;
  return row ?? null;
}

export type TranslationBundle = {
  defaultLocale: string;
  canonical: EntityContent & { latitude: number | null; longitude: number | null };
  translations: (TranslationRowData & {
    locale: string;
    status: TranslationStatus;
    stale_fields: TranslationField[];
  })[];
};

export async function translationBundle(
  kind: EntityKind,
  id: string,
): Promise<TranslationBundle | null> {
  const canonical = await loadCanonical(kind, id);
  if (!canonical) return null;
  const { table, idColumn } = TABLES[kind];
  const rows = await sql<(TranslationRowData & { locale: string })[]>`
    select locale, name, description, address, city, state_region, postcode, country, country_code,
           ai_translated_at, ai_content_hash, manual_edited_at, field_hashes
    from ${sql(table)} where ${sql(idColumn)} = ${id} order by locale`;
  return {
    defaultLocale: canonical.defaultLocale,
    canonical: {
      ...canonical.content,
      latitude: canonical.latitude,
      longitude: canonical.longitude,
    },
    translations: rows.map((row) => ({
      ...row,
      ...translationStatus(row, canonical.content),
    })),
  };
}

/**
 * Manual save. A save that does not change the stored content is a no-op (no
 * `updated_at` bump, no manual marker). When the content changes, the manual
 * marker is set only if the new content differs from the AI output — restoring
 * the AI text clears it. AI columns are never touched here.
 */
export async function saveManualTranslation(
  kind: EntityKind,
  id: string,
  locale: string,
  content: EntityContent,
  userId: string,
  existing: TranslationRowData | null,
): Promise<{ changed: boolean }> {
  if (!hasAnyContent(content)) {
    if (!existing) return { changed: false };
  }
  if (existing && contentHash(content) === contentHash(normalizeContent(existing))) {
    return { changed: false };
  }
  const restoresAi = existing?.ai_content_hash
    ? contentHash(content) === existing.ai_content_hash
    : false;
  const { table, idColumn } = TABLES[kind];
  await sql`
    insert into ${sql(table)}
      (${sql(idColumn)}, locale, name, description, address, city, state_region, postcode, country,
       country_code, manual_edited_at, updated_by, updated_at)
    values (${id}, ${locale}, ${content.name}, ${content.description}, ${content.address},
            ${content.city}, ${content.state_region}, ${content.postcode}, ${content.country},
            ${content.country_code}, ${restoresAi ? null : new Date()}, ${userId}, now())
    on conflict (${sql(idColumn)}, locale) do update set
      name = excluded.name, description = excluded.description, address = excluded.address,
      city = excluded.city, state_region = excluded.state_region, postcode = excluded.postcode,
      country = excluded.country, country_code = excluded.country_code,
      manual_edited_at = excluded.manual_edited_at,
      updated_by = excluded.updated_by, updated_at = now()`;
  return { changed: true };
}

/** Worker-side upsert of an AI translation, with the full AI metadata. */
export async function applyAiTranslation(
  kind: EntityKind,
  id: string,
  locale: string,
  content: EntityContent,
  meta: { userId: string; provider: string; model: string; canonical: EntityContent },
): Promise<void> {
  const { table, idColumn } = TABLES[kind];
  await sql`
    insert into ${sql(table)}
      (${sql(idColumn)}, locale, name, description, address, city, state_region, postcode, country,
       country_code, ai_translated_at, ai_model, ai_content_hash, field_hashes, manual_edited_at,
       updated_by, updated_at)
    values (${id}, ${locale}, ${content.name}, ${content.description}, ${content.address},
            ${content.city}, ${content.state_region}, ${content.postcode}, ${content.country},
            ${content.country_code}, now(), ${`${meta.provider}:${meta.model}`},
            ${contentHash(content)}, ${sql.json(sourceHashes(meta.canonical) as never)}, null,
            ${meta.userId}, now())
    on conflict (${sql(idColumn)}, locale) do update set
      name = excluded.name, description = excluded.description, address = excluded.address,
      city = excluded.city, state_region = excluded.state_region, postcode = excluded.postcode,
      country = excluded.country, country_code = excluded.country_code,
      ai_translated_at = excluded.ai_translated_at, ai_model = excluded.ai_model,
      ai_content_hash = excluded.ai_content_hash, field_hashes = excluded.field_hashes,
      manual_edited_at = excluded.manual_edited_at,
      updated_by = excluded.updated_by, updated_at = now()`;
}
