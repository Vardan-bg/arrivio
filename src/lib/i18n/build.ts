import { rebrandUiResources } from '@/lib/brand';
import { createInstance, type i18n as I18n } from 'i18next';

import en from '@/i18n/locales/en.json';
import { listLanguages } from '@/lib/public/entities';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;

/** Locales shipped in the JS bundle; always available offline. */
const BUNDLED: Record<string, Record<string, unknown>> = {
  en: en as Record<string, unknown>,
};

type Manifest = { languages: Record<string, { version: string; file: string }> };

type Resolved = { languages: string[]; instances: Map<string, I18n> };

let resolved: Resolved | null = null;

/** Local/offline builds may opt out of the strict production checks. */
function allowFallback(): boolean {
  return process.env.SEO_ALLOW_FALLBACK === '1';
}

function localesBaseUrl(): string | null {
  return SUPABASE_URL ? `${SUPABASE_URL}/storage/v1/object/public/locales` : null;
}

/** null = no manifest published yet (fine); throws on a real fetch failure. */
async function fetchManifest(): Promise<Manifest | null> {
  const base = localesBaseUrl();
  if (!base) return null;
  const res = await fetch(`${base}/manifest.json`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`manifest fetch failed (${res.status})`);
  return (await res.json()) as Manifest;
}

async function fetchResources(file: string): Promise<Record<string, unknown> | null> {
  const base = localesBaseUrl();
  if (!base) return null;
  const res = await fetch(`${base}/${file}`);
  if (!res.ok) return null;
  return (await res.json()) as Record<string, unknown>;
}

/** Isolated i18n instance for one locale; fully initialized before it is used. */
async function createLocaleInstance(
  locale: string,
  resources: Record<string, unknown>,
): Promise<I18n> {
  const instance = createInstance();
  await instance.init({
    resources: {
      en: { translation: en },
      [locale]: { translation: rebrandUiResources(resources) },
    },
    lng: locale,
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  return instance;
}

/**
 * Resolve the set of locales to statically export and build one isolated i18n
 * instance per locale.
 *
 * Set = enabled DB languages ∩ (bundled ∪ published UI locales). A language is
 * exported only when it has real UI strings, so prerendered HTML is localized
 * rather than English fallback. In production this throws when the language
 * list or a required resource cannot be loaded — it never silently falls back.
 */
export async function resolveBuildLanguages(): Promise<string[]> {
  if (resolved) return resolved.languages;

  let enabled: string[];
  try {
    const rows = await listLanguages();
    enabled = rows.filter((r) => r.enabled).map((r) => r.code);
  } catch (err) {
    if (!allowFallback()) throw new Error(`SEO build: could not load languages — ${String(err)}`);
    enabled = Object.keys(BUNDLED);
  }

  let manifest: Manifest | null = null;
  try {
    manifest = await fetchManifest();
  } catch (err) {
    if (!allowFallback())
      throw new Error(`SEO build: could not load locale manifest — ${String(err)}`);
  }
  const published = manifest?.languages ?? {};
  const available = new Set([...Object.keys(BUNDLED), ...Object.keys(published)]);

  const languages = enabled.filter((code) => available.has(code));
  if (!languages.includes('en')) languages.unshift('en');
  if (languages.length === 0) throw new Error('SEO build: no exportable languages');

  const instances = new Map<string, I18n>();
  for (const code of languages) {
    let resources = BUNDLED[code];
    if (!resources) {
      const entry = published[code];
      const fetched = entry ? await fetchResources(entry.file) : null;
      if (!fetched) throw new Error(`SEO build: missing UI resources for "${code}"`);
      resources = fetched;
    }
    instances.set(code, await createLocaleInstance(code, resources));
  }

  resolved = { languages, instances };
  return languages;
}

/** The resolved export set (null before `resolveBuildLanguages` ran). */
export function getExportLanguages(): string[] | null {
  return resolved?.languages ?? null;
}

/** Per-locale instance for server rendering (null on the client / before resolve). */
export function getBuildInstance(locale: string): I18n | null {
  return resolved?.instances.get(locale) ?? null;
}
