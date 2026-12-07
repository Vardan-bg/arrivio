import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { Platform } from 'react-native';
import { getLocales } from 'expo-localization';

import i18n, { supportedLanguages } from '@/i18n';
import { updateAccountLocale } from '@/lib/api/account';
import { setLocaleCookie } from '@/lib/i18n/locale-cookie';
import { setCurrentLocale } from '@/lib/i18n/current';
import { DEFAULT_LOCALE, DEFAULT_LANGUAGES, type Language } from '@/lib/i18n/languages';
import { normalizeLocale, resolveLocale } from '@/lib/i18n/resolve-locale';
import { ensureLocaleResources, getPublishedLocaleCodes } from '@/lib/i18n/runtime';
import { listLanguages } from '@/lib/public/entities';
import { storage } from '@/lib/storage';

const STORAGE_KEY = 'attndio.uiLocale';

function deviceLanguage(): string | null {
  try {
    return getLocales()[0]?.languageCode ?? null;
  } catch {
    return null;
  }
}

/**
 * The DB `languages` table is the source of truth for the language list (admins
 * add/disable/order). `DEFAULT_LANGUAGES` is only a fallback for offline / the
 * static export (effects don't run during SSG, so prerendered pages use it).
 */
async function fetchLanguageRows(fresh = false): Promise<Language[]> {
  try {
    const rows = await listLanguages({ fresh });
    return rows.length
      ? rows.map((r) => ({
          code: r.code,
          englishName: r.english_name,
          nativeName: r.native_name,
          flag: r.flag ?? '',
          rtl: r.rtl,
          enabled: r.enabled,
        }))
      : DEFAULT_LANGUAGES;
  } catch {
    return DEFAULT_LANGUAGES;
  }
}

type LocaleContextValue = {
  /** Current UI locale (BCP-47 code). */
  locale: string;
  /** All enabled languages (public/admin selectors). */
  languages: Language[];
  /** Every language registry row, including disabled languages (admin only). */
  allLanguages: Language[];
  /** Codes of enabled `languages`. */
  availableLocales: string[];
  /** Enabled languages with bundled or published UI resources. */
  runtimeLocales: string[];
  /** False until the DB language list and published manifest have loaded. */
  isLocaleReady: boolean;
  /** True once the stored/account/device locale has been resolved. */
  isLocaleResolved: boolean;
  /**
   * Switch the UI locale. `persist` writes the AsyncStorage + account
   * preference; `url` marks an explicit URL locale so the late device/account
   * resolution never overwrites it.
   */
  setLocale: (code: string, options?: { persist?: boolean; url?: boolean }) => void;
  /** Re-read the language list (e.g. after an admin adds a language). */
  refreshLanguages: () => Promise<void>;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

/** Enabled languages that have bundled or published UI resources. */
export function runtimeCodes(languages: Language[], published: string[] | null): string[] {
  const known = new Set([...supportedLanguages, ...(published ?? [])]);
  return languages
    .filter((language) => language.enabled !== false)
    .map((language) => language.code)
    .filter((code) => known.has(code));
}

type LocaleProviderProps = PropsWithChildren<{
  /** Signed-in account's stored UI locale (`profiles.locale`), when known. */
  accountLocale?: string | null;
  /** False while the session/profile is still being restored. */
  accountReady?: boolean;
  /** Account id used to record an explicit choice in `profiles.locale`. */
  accountId?: string | null;
}>;

export function LocaleProvider({
  children,
  accountLocale = null,
  accountReady = true,
  accountId = null,
}: LocaleProviderProps) {
  const [locale, setLocaleState] = useState(i18n.language || DEFAULT_LOCALE);
  const [allLanguages, setAllLanguages] = useState<Language[]>(DEFAULT_LANGUAGES);
  const [languages, setLanguages] = useState<Language[]>(DEFAULT_LANGUAGES);
  const [runtimeLocales, setRuntimeLocales] = useState<string[]>([...supportedLanguages]);
  const [isLocaleReady, setIsLocaleReady] = useState(false);
  const [isLocaleResolved, setIsLocaleResolved] = useState(false);
  // undefined = storage read still in flight, null = nothing stored.
  const [persisted, setPersisted] = useState<string | null | undefined>(undefined);
  // Set once any locale is chosen explicitly — the URL prefix (public pages) or
  // the user (language menu). It stops the async device/account resolution
  // below from clobbering that choice: without it, a Russian phone opening
  // `/en` would resolve its OS language and flip the page to Russian.
  const explicitRef = useRef(false);

  const apply = useCallback((code: string, persist: boolean) => {
    setLocaleState(code);
    setCurrentLocale(code);
    // i18next falls back to `en` for locales we have no UI strings for; setting
    // the language anyway keeps `i18n.language`/dir correct for content pages.
    void i18n.changeLanguage(code);
    if (persist) {
      void storage.set(STORAGE_KEY, code);
      // Web only: lets the Pages Function pick the saved language for `/`
      // before the app boots.
      setLocaleCookie(code);
    }
    // Runtime UI localization: fetch a published locale from Storage (if any)
    // and re-render once its strings are registered.
    void ensureLocaleResources(code).then((added) => {
      if (added) void i18n.changeLanguage(code);
    });
  }, []);

  const available = useMemo(() => languages.map((l) => l.code), [languages]);

  // The static shell is shared by every client-rendered route, so its document
  // language/direction must follow the active locale after hydration and on
  // client-side language switches. Prerendered pages already carry this in
  // their HTML; this keeps the fallback path (and client navigation) consistent.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const language = languages.find((item) => item.code === locale);
    document.documentElement.lang = locale;
    document.documentElement.dir = language?.rtl ? 'rtl' : 'ltr';
  }, [locale, languages]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [all, published] = await Promise.all([
        fetchLanguageRows(),
        getPublishedLocaleCodes().catch(() => null),
      ]);
      if (cancelled) return;
      const langs = all.filter((language) => language.enabled !== false);
      setAllLanguages(all);
      setLanguages(langs);
      setRuntimeLocales(runtimeCodes(all, published));
      setIsLocaleReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // The stored device preference is read in parallel with the language fetch,
  // so a returning visitor is not switched to a translated URL one network
  // round-trip later than necessary.
  useEffect(() => {
    let cancelled = false;
    void storage.get(STORAGE_KEY).then((value) => {
      if (cancelled) return;
      // Existing installs saved a choice before the cookie existed; mirror it
      // so the next bare-domain visit is negotiated correctly.
      if (value) setLocaleCookie(value);
      setPersisted(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Before the published manifest arrives only the registry is known; use it so
  // a fresh install can open its language immediately. The layout's URL guard
  // still corrects a registry language that has no UI resources once ready.
  const resolutionPool = useMemo(
    () => (isLocaleReady ? runtimeLocales : DEFAULT_LANGUAGES.map((language) => language.code)),
    [isLocaleReady, runtimeLocales],
  );

  // Locale-less entry only (mobile cold start; a web URL with no locale segment
  // when the host serves the app instead of redirecting): stored choice ->
  // account preference (new device) -> device/browser -> English. A URL that
  // already carries a locale marks itself explicit in the layout and is never
  // flipped here, so indexed `/<locale>/...` pages stay canonical.
  useEffect(() => {
    if (persisted === undefined || !accountReady) return;
    if (!explicitRef.current) {
      const next = resolveLocale({
        persisted,
        profile: accountLocale,
        device: deviceLanguage(),
        available: resolutionPool,
      });
      apply(next, false);
    }
    // Deferred so the flag lands in the next render together with the applied
    // locale; a synchronous setState in an effect is banned by the lint rule.
    queueMicrotask(() => setIsLocaleResolved(true));
  }, [persisted, accountReady, accountLocale, resolutionPool, apply]);

  const refreshLanguages = useCallback(async () => {
    const [all, published] = await Promise.all([
      fetchLanguageRows(true),
      getPublishedLocaleCodes({ fresh: true }).catch(() => null),
    ]);
    setAllLanguages(all);
    setLanguages(all.filter((language) => language.enabled !== false));
    const runtime = runtimeCodes(all, published);
    setRuntimeLocales(runtime);
    setIsLocaleReady(true);
    // A lifecycle change can remove the current language while the admin panel
    // is open. Fall back immediately; public URLs are also redirected by the
    // locale layout guard.
    if (!runtime.includes(locale)) apply(DEFAULT_LOCALE, false);
  }, [apply, locale]);

  const setLocale = useCallback(
    (code: string, options?: { persist?: boolean; url?: boolean }) => {
      // An explicit URL prefix (public pages) or a saved user selection outranks
      // the device/account default. Mark it before `apply` so a resolution
      // already in flight cannot overwrite it.
      if (options?.persist || options?.url) explicitRef.current = true;
      // A DB language without bundled/published strings is not usable as a UI
      // locale; normalize and fall back instead of showing English at its URL.
      // Before the manifest arrives, accept any registry code so a prerendered
      // non-English page hydrates in its own injected language instead of
      // briefly flipping to English; the URL guard corrects unavailable codes.
      const pool = isLocaleReady
        ? runtimeLocales
        : [...runtimeLocales, ...DEFAULT_LANGUAGES.map((language) => language.code)];
      const normalized = normalizeLocale(code, pool) ?? DEFAULT_LOCALE;
      apply(normalized, options?.persist ?? true);
      // Record the choice on the account so it follows the person to another
      // device and drives localized email. Fire-and-forget: a stale backend or
      // offline device must not block the UI switch.
      if (options?.persist && accountId && normalized !== accountLocale) {
        void updateAccountLocale(normalized).catch(() => {});
      }
    },
    [apply, runtimeLocales, isLocaleReady, accountId, accountLocale],
  );

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      languages,
      allLanguages,
      availableLocales: available,
      runtimeLocales,
      isLocaleReady,
      isLocaleResolved,
      setLocale,
      refreshLanguages,
    }),
    [
      locale,
      languages,
      allLanguages,
      available,
      runtimeLocales,
      isLocaleReady,
      isLocaleResolved,
      setLocale,
      refreshLanguages,
    ],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error('useLocale must be used within LocaleProvider');
  return ctx;
}
