import { DEFAULT_LOCALE, findLanguage, type Language } from '@/lib/i18n/languages';

/**
 * Map any BCP-47 tag to a supported code: exact match first (case-insensitive),
 * then the base language ('en-US' -> 'en', 'zh-Hant' -> 'zh-CN'). Returns null
 * when nothing matches, so callers can apply their own fallback.
 */
export function normalizeLocale(
  tag: string | null | undefined,
  available: string[],
): string | null {
  if (!tag) return null;
  const lowered = tag.toLowerCase();
  const exact = available.find((c) => c.toLowerCase() === lowered);
  if (exact) return exact;
  const base = lowered.split('-')[0];
  const byBase = available.find((c) => c.toLowerCase() === base);
  if (byBase) return byBase;
  // Chinese is the one registry entry with a region suffix and no bare 'zh'.
  if (base === 'zh') {
    const zh = available.find((c) => c.toLowerCase().startsWith('zh'));
    if (zh) return zh;
  }
  return null;
}

export type LocaleResolutionInput = {
  /** Explicit locale from a web URL segment; wins when valid (public pages). */
  urlLocale?: string | null;
  /** Last explicit choice on this device (AsyncStorage/localStorage). */
  persisted?: string | null;
  /** The signed-in account's stored UI locale (`profiles.locale`), for new devices. */
  profile?: string | null;
  /** Device/browser language. */
  device?: string | null;
  /** Locales the app/site can actually render. */
  available: string[];
  fallback?: string;
};

/**
 * Deterministic language resolution shared by app and web:
 * URL -> exported locale -> new-device profile -> device/browser -> fallback ('en').
 * Unknown/unsupported values are skipped, never fatal.
 */
export function resolveLocale({
  urlLocale,
  persisted,
  profile,
  device,
  available,
  fallback = DEFAULT_LOCALE,
}: LocaleResolutionInput): string {
  return (
    normalizeLocale(urlLocale, available) ??
    normalizeLocale(persisted, available) ??
    normalizeLocale(profile, available) ??
    normalizeLocale(device, available) ??
    (available.includes(fallback) ? fallback : (available[0] ?? fallback))
  );
}

export function languageOptions(codes: string[], all: Language[]): Language[] {
  return codes
    .map((code) => findLanguage(code, all))
    .filter((l): l is Language => Boolean(l));
}
