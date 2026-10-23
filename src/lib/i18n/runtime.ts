import { rebrandUiResources } from '@/lib/brand';
import i18n, { supportedLanguages } from '@/i18n';
import { storage } from '@/lib/storage';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const MANIFEST_KEY = 'attndio.i18n.manifest';
const CACHE_PREFIX = 'attndio.i18n.';
const MANIFEST_TTL_MS = 60 * 1000;

type Manifest = {
  version: string;
  generatedAt: string;
  languages: Record<string, { version: string; file: string }>;
};

function baseUrl(): string | null {
  return SUPABASE_URL ? `${SUPABASE_URL}/storage/v1/object/public/locales` : null;
}

async function fetchManifest(fresh = false): Promise<Manifest | null> {
  const base = baseUrl();
  if (!base) return null;
  if (!fresh) {
    try {
      const raw = await storage.get(MANIFEST_KEY);
      if (raw) {
        const cached = JSON.parse(raw) as { at: number; manifest: Manifest };
        if (Date.now() - cached.at < MANIFEST_TTL_MS) return cached.manifest;
      }
    } catch {
      /* fall through to a network fetch */
    }
  }
  try {
    // Admin lifecycle changes replace this object in place. Skipping only our
    // device cache still lets the browser/CDN return the disabled-language
    // manifest (cached for 60s), even after enabling completed successfully.
    const url = `${base}/manifest.json${fresh ? `?refresh=${Date.now()}` : ''}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const manifest = (await res.json()) as Manifest;
    // Resource loading immediately after the refresh must see this manifest,
    // rather than racing an outstanding write of the previous disabled state.
    await storage.set(MANIFEST_KEY, JSON.stringify({ at: Date.now(), manifest }));
    return manifest;
  } catch {
    return null;
  }
}

/** Codes already registered (bundled or previously fetched). */
const loaded = new Set<string>(supportedLanguages);

/** Locales with a published UI resource; `null` when the manifest is unavailable. */
export async function getPublishedLocaleCodes(options?: {
  fresh?: boolean;
}): Promise<string[] | null> {
  const manifest = await fetchManifest(options?.fresh);
  return manifest ? Object.keys(manifest.languages) : null;
}

/**
 * Load a published UI locale from Supabase Storage and register it with
 * i18next. Cached in AsyncStorage keyed by the manifest version; bundled
 * English never hits the network. Returns true when resources were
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
    const raw = await storage.get(cacheKey);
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
      void storage.set(cacheKey, JSON.stringify({ version: entry.version, data: resources }));
    } catch {
      return false;
    }
  }

  i18n.addResourceBundle(code, 'translation', rebrandUiResources(resources), true, true);
  loaded.add(code);
  return true;
}
