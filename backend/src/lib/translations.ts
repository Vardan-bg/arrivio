import { createHash } from 'node:crypto';

import type postgres from 'postgres';

import { sql } from '../db';

/**
 * Translatable entity content: the fields every `*_translations` row stores,
 * the canonical source shape, and the AI/manual origin state derived from the
 * per-row markers. Used by the translation routes (single + batch saves) and
 * the AI job worker so save-time and translate-time agree on what "changed"
 * means.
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

/** `ai` = stored text is exactly the AI output, `manual` = edited or written
 *  by hand, `empty` = no text yet. Freshness is not tracked by design. */
export type TranslationStatus = 'ai' | 'manual' | 'empty';

export type TranslationRowData = Record<TranslationField, string | null> & {
  ai_translated_at: Date | string | null;
  ai_content_hash: string | null;
  manual_edited_at: Date | string | null;
};

export type CanonicalData = {
  defaultLocale: string;
  content: EntityContent;
  latitude: number | null;
  longitude: number | null;
};

/** The shared client or a transaction handle (`sql.begin`) — same query surface. */
export type TranslationDb = postgres.ISql;

/** One locale's text as exposed by the `*_with_content` views' JSON column. */
type TranslationJson = Partial<Record<TranslationField, string | null>> & { locale?: string };

/**
 * Resolve entity text for a locale from a view's `translations` JSON: each field
 * prefers that locale's row and falls back to the source-locale row. Mirrors the
 * client's `resolveEntityContent` / `localizeByName`.
 */
export function resolveTranslationContent(
  translations: unknown,
  locale: string | null | undefined,
  defaultLocale: string | null | undefined,
): Record<TranslationField, string | null> {
  const rows = Array.isArray(translations) ? (translations as TranslationJson[]) : [];
  const source = defaultLocale ? rows.find((r) => r.locale === defaultLocale) : undefined;
  const row = locale ? rows.find((r) => r.locale === locale) : undefined;
  const out = {} as Record<TranslationField, string | null>;
  for (const field of TRANSLATION_FIELDS) {
    const value = row?.[field] ?? source?.[field];
    out[field] = typeof value === 'string' && value ? value : null;
  }
  return out;
}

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
    else if (typeof value === 'number' || typeof value === 'boolean') content[field] = String(value);
    else throw new Error(`ai response field "${field}" is not text`);
  }
  return content;
}

export function contentHash(content: EntityContent): string {
  return hashValue(TRANSLATION_FIELDS.map((field) => content[field]).join('\u0000'));
}

export function hasAnyContent(content: EntityContent): boolean {
  return TRANSLATION_FIELDS.some((field) => content[field] !== '');
}

/**
 * AI/manual origin of one translation row: `empty` without text, `ai` when the
 * stored content is exactly what the AI produced, `manual` otherwise (no AI
 * origin, or edited after generation).
 */
export function translationStatus(row: TranslationRowData): TranslationStatus {
  const content = normalizeContent(row);
  if (!hasAnyContent(content)) return 'empty';
  if (!row.ai_translated_at) return 'manual';
  return contentHash(content) === row.ai_content_hash ? 'ai' : 'manual';
}

/**
 * The entity's source content: `default_locale`, its source-locale translation
 * row (the language other languages are translated from), and the physical
 * coordinates that stay on the entity. Null when the entity does not exist.
 */
export async function loadCanonical(
  kind: EntityKind,
  id: string,
  db: TranslationDb = sql,
): Promise<CanonicalData | null> {
  const { table, idColumn, parent } = TABLES[kind];
  const [row] = await db<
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
  >`select e.default_locale, t.name, t.description, t.address, t.city, t.state_region,
           t.postcode, t.country, t.country_code, e.latitude, e.longitude
    from ${db(parent)} e
    left join ${db(table)} t on t.${db(idColumn)} = e.id and t.locale = e.default_locale
    where e.id = ${id}`;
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
  db: TranslationDb = sql,
): Promise<TranslationRowData | null> {
  const { table, idColumn } = TABLES[kind];
  const [row] = await db<TranslationRowData[]>`
    select name, description, address, city, state_region, postcode, country, country_code,
           ai_translated_at, ai_content_hash, manual_edited_at
    from ${db(table)}
    where ${db(idColumn)} = ${id} and locale = ${locale}`;
  return row ?? null;
}

export type TranslationBundle = {
  defaultLocale: string;
  canonical: EntityContent & { latitude: number | null; longitude: number | null };
  translations: (TranslationRowData & { locale: string; status: TranslationStatus })[];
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
           ai_translated_at, ai_content_hash, manual_edited_at
    from ${sql(table)} where ${sql(idColumn)} = ${id} order by locale`;
  return {
    defaultLocale: canonical.defaultLocale,
    canonical: {
      ...canonical.content,
      latitude: canonical.latitude,
      longitude: canonical.longitude,
    },
    translations: rows.map((row) => ({ ...row, status: translationStatus(row) })),
  };
}

/**
 * AI origin of a saved draft: the job whose output the editor is confirming.
 * Stamping these values keeps the AI-vs-manual distinction (`contentHash`
 * equality with the stored text = untouched AI output).
 */
export type AiOrigin = {
  contentHash: string;
  model: string | null;
  translatedAt: Date | string | null;
};

/**
 * Persist one locale. A save whose content is identical to the stored content
 * is a no-op (no `updated_at` bump, no manual marker) — unless it carries an
 * AI origin, which must be stamped even for identical text (the user is
 * confirming AI output). Without an origin the existing AI columns are kept,
 * and the manual marker is derived by comparing the content to the stored AI
 * output hash: restoring the AI text clears it.
 */
export async function saveManualTranslation(
  kind: EntityKind,
  id: string,
  locale: string,
  content: EntityContent,
  userId: string,
  existing: TranslationRowData | null,
  opts: { db?: TranslationDb; aiOrigin?: AiOrigin | null } = {},
): Promise<{ changed: boolean }> {
  const db = opts.db ?? sql;
  const origin = opts.aiOrigin ?? null;
  if (!origin) {
    if (!hasAnyContent(content) && !existing) return { changed: false };
    if (existing && contentHash(content) === contentHash(normalizeContent(existing))) {
      return { changed: false };
    }
  }
  const aiContentHash = origin ? origin.contentHash : (existing?.ai_content_hash ?? null);
  const manualAt = aiContentHash && contentHash(content) === aiContentHash ? null : new Date();
  const { table, idColumn } = TABLES[kind];
  await db`
    insert into ${db(table)} as t
      (${db(idColumn)}, locale, name, description, address, city, state_region, postcode, country,
       country_code, ai_translated_at, ai_model, ai_content_hash, manual_edited_at, updated_by,
       updated_at)
    values (${id}, ${locale}, ${content.name}, ${content.description}, ${content.address},
            ${content.city}, ${content.state_region}, ${content.postcode}, ${content.country},
            ${content.country_code}, ${origin?.translatedAt ?? null}, ${origin?.model ?? null},
            ${origin?.contentHash ?? null}, ${manualAt}, ${userId}, now())
    on conflict (${db(idColumn)}, locale) do update set
      name = excluded.name, description = excluded.description, address = excluded.address,
      city = excluded.city, state_region = excluded.state_region, postcode = excluded.postcode,
      country = excluded.country, country_code = excluded.country_code,
      ai_translated_at = coalesce(excluded.ai_translated_at, t.ai_translated_at),
      ai_model = coalesce(excluded.ai_model, t.ai_model),
      ai_content_hash = coalesce(excluded.ai_content_hash, t.ai_content_hash),
      manual_edited_at = excluded.manual_edited_at,
      updated_by = excluded.updated_by, updated_at = now()`;
  return { changed: true };
}

/**
 * Merge a partial content body over the stored row and upsert it. Absent fields
 * keep their stored value; the default/source locale is just another row.
 */
export async function mergeAndSaveTranslation(
  kind: EntityKind,
  id: string,
  locale: string,
  body: Partial<Record<TranslationField, unknown>>,
  userId: string,
  opts: { db?: TranslationDb; aiOrigin?: AiOrigin | null } = {},
): Promise<{ changed: boolean }> {
  const db = opts.db ?? sql;
  const existing = await loadTranslationRow(kind, id, locale, db);
  const base = existing ? normalizeContent(existing) : emptyContent();
  const merged = { ...base };
  for (const field of TRANSLATION_FIELDS) {
    const value = body[field];
    if (typeof value === 'string') merged[field] = value;
  }
  return saveManualTranslation(kind, id, locale, merged, userId, existing, {
    db,
    aiOrigin: opts.aiOrigin ?? null,
  });
}

/** Worker-side upsert of an AI translation (create-time apply mode). */
export async function applyAiTranslation(
  kind: EntityKind,
  id: string,
  locale: string,
  content: EntityContent,
  meta: { userId: string; provider: string; model: string },
): Promise<void> {
  const { table, idColumn } = TABLES[kind];
  await sql`
    insert into ${sql(table)}
      (${sql(idColumn)}, locale, name, description, address, city, state_region, postcode, country,
       country_code, ai_translated_at, ai_model, ai_content_hash, manual_edited_at,
       updated_by, updated_at)
    values (${id}, ${locale}, ${content.name}, ${content.description}, ${content.address},
            ${content.city}, ${content.state_region}, ${content.postcode}, ${content.country},
            ${content.country_code}, now(), ${`${meta.provider}:${meta.model}`},
            ${contentHash(content)}, null, ${meta.userId}, now())
    on conflict (${sql(idColumn)}, locale) do update set
      name = excluded.name, description = excluded.description, address = excluded.address,
      city = excluded.city, state_region = excluded.state_region, postcode = excluded.postcode,
      country = excluded.country, country_code = excluded.country_code,
      ai_translated_at = excluded.ai_translated_at, ai_model = excluded.ai_model,
      ai_content_hash = excluded.ai_content_hash,
      manual_edited_at = excluded.manual_edited_at,
      updated_by = excluded.updated_by, updated_at = now()`;
}
