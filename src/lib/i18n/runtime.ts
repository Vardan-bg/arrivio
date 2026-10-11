import AsyncStorage from '@react-native-async-storage/async-storage';

import i18n, { supportedLanguages } from '@/i18n';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const MANIFEST_KEY = 'arrivio.i18n.manifest';
const CACHE_PREFIX = 'arrivio.i18n.';
const MANIFEST_TTL_MS = 5 * 60 * 1000;

type Manifest = {
  version: string;
  generatedAt: string;
  languages: Record<string, { version: string; file: string }>;
};

function baseUrl(): string | null {
  return SUPABASE_URL ? `${SUPABASE_URL}/storage/v1/object/public/locales` : null;
}

async function fetchManifest(): Promise<Manifest | null> {
  const base = baseUrl();
  if (!base) return null;
  try {
    const raw = await AsyncStorage.getItem(MANIFEST_KEY);
    if (raw) {
      const cached = JSON.parse(raw) as { at: number; manifest: Manifest };
      if (Date.now() - cached.at < MANIFEST_TTL_MS) return cached.manifest;
    }
  } catch {
    /* fall through to a network fetch */
  }
  try {
    const res = await fetch(`${base}/manifest.json`);
    if (!res.ok) return null;
    const manifest = (await res.json()) as Manifest;
    void AsyncStorage.setItem(MANIFEST_KEY, JSON.stringify({ at: Date.now(), manifest })).catch(
      () => {},
    );
    return manifest;
  } catch {
    return null;
  }
}

/** Codes already registered (bundled or previously fetched). */
const loaded = new Set<string>(supportedLanguages);

/**
 * Load a published UI locale from Supabase Storage and register it with
 * i18next. Cached in AsyncStorage keyed by the manifest version; bundled
 * locales (en/es) never hit the network. Returns true when resources were
 * added (the caller should re-render the current language).
 */
export async function ensureLocaleResources(code: string): Promise<boolean> {
  if (loaded.has(code)) return false;
  const base = baseUrl();
  if (!base) return false;

  const manifest = await fetchManifest();
  const entry = manifest?.languages[code];
  if (!entry) return false;

  const cacheKey = `${CACHE_PREFIX}${code}`;
  let resources: Record<string, unknown> | null = null;
  try {
    const raw = await AsyncStorage.getItem(cacheKey);
    if (raw) {
      const cached = JSON.parse(raw) as { version: string; data: Record<string, unknown> };
      if (cached.version === entry.version) resources = cached.data;
    }
  } catch {
    /* ignore cache errors */
  }

  if (!resources) {
    try {
      const res = await fetch(`${base}/${entry.file}`);
      if (!res.ok) return false;
      resources = (await res.json()) as Record<string, unknown>;
      void AsyncStorage.setItem(
        cacheKey,
        JSON.stringify({ version: entry.version, data: resources }),
      ).catch(() => {});
    } catch {
      return false;
    }
  }

  i18n.addResourceBundle(code, 'translation', resources, true, true);
  loaded.add(code);
  return true;
}
