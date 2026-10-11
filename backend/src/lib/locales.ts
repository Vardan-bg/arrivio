import { createHash } from 'node:crypto';

import { sql } from '../db';
import { uploadPublicObject } from './storage';

export const LOCALES_BUCKET = 'locales';
/** Versioned files never change → cache forever. */
const IMMUTABLE = 'public, max-age=31536000, immutable';
/** The manifest must be re-read so new versions are seen. */
const SHORT = 'public, max-age=60';

export function hashJson(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
}

type ResourceRow = { code: string; data: unknown; version: string };

type Manifest = {
  version: string;
  generatedAt: string;
  languages: Record<string, { version: string; file: string }>;
};

/** Build the manifest from the PG source of truth (never from Storage). */
async function buildManifest(): Promise<{ manifest: Manifest; rows: ResourceRow[] }> {
  const rows = await sql<ResourceRow[]>`
    select code, data, version from language_resources order by code`;
  const languages: Manifest['languages'] = {};
  for (const r of rows) {
    languages[r.code] = { version: r.version, file: `${r.code}.${r.version}.json` };
  }
  return {
    manifest: { version: hashJson(languages), generatedAt: new Date().toISOString(), languages },
    rows,
  };
}

async function uploadResource(row: ResourceRow): Promise<void> {
  await uploadPublicObject(LOCALES_BUCKET, `${row.code}.${row.version}.json`, JSON.stringify(row.data), {
    contentType: 'application/json',
    cacheControl: IMMUTABLE,
  });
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
    select code, data, version from language_resources where code = ${code}`;
  if (!row) throw new Error(`no stored resources for ${code}`);
  await uploadResource(row);
  const { manifest } = await buildManifest();
  await uploadManifest(manifest);
}

/** Republish every stored language + the manifest (ops/CI command). */
export async function publishAll(): Promise<string[]> {
  const { manifest, rows } = await buildManifest();
  for (const row of rows) await uploadResource(row);
  await uploadManifest(manifest);
  return rows.map((r) => r.code);
}
