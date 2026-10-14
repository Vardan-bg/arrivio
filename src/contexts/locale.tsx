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

import i18n from '@/i18n';
import { setCurrentLocale } from '@/lib/i18n/current';
import { DEFAULT_LOCALE, DEFAULT_LANGUAGES, type Language } from '@/lib/i18n/languages';
import { resolveLocale } from '@/lib/i18n/resolve-locale';
import { ensureLocaleResources } from '@/lib/i18n/runtime';
import { listLanguages } from '@/lib/public/entities';
import { storage } from '@/lib/storage';

const STORAGE_KEY = 'arrivio.uiLocale';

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
async function fetchLanguages(): Promise<Language[]> {
  try {
    const rows = await listLanguages();
    const enabled = rows
      .filter((r) => r.enabled)
      .map((r) => ({
        code: r.code,
        englishName: r.english_name,
        nativeName: r.native_name,
        flag: r.flag ?? '',
        rtl: r.rtl,
      }));
    return enabled.length > 0 ? enabled : DEFAULT_LANGUAGES;
  } catch {
    return DEFAULT_LANGUAGES;
  }
}

type LocaleContextValue = {
  /** Current UI locale (BCP-47 code). */
  locale: string;
  /** All languages the app can present (DB-driven, static fallback). */
  languages: Language[];
  /** Codes of `languages`, for resolution/validation. */
  availableLocales: string[];
  /**
   * Switch the UI locale. `persist` writes the AsyncStorage preference; URL-driven
   * public pages pass `false` so navigating /hy/... does not overwrite the user's
   * saved choice.
   */
  setLocale: (code: string, options?: { persist?: boolean }) => void;
  /** Re-read the language list (e.g. after an admin adds a language). */
  refreshLanguages: () => Promise<void>;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: PropsWithChildren) {
  const [locale, setLocaleState] = useState(i18n.language || DEFAULT_LOCALE);
  const [languages, setLanguages] = useState<Language[]>(DEFAULT_LANGUAGES);
  // Set once any locale is chosen explicitly — the URL prefix (public pages) or
  // the user (language menu). It stops the async device/persisted resolution
  // below from clobbering that choice: without it, a Russian phone opening
  // `/en` would resolve its OS language and flip the page to Russian.
  const explicitRef = useRef(false);

  const apply = useCallback((code: string, persist: boolean) => {
    setLocaleState(code);
    setCurrentLocale(code);
    // i18next falls back to `en` for locales we have no UI strings for; setting
    // the language anyway keeps `i18n.language`/dir correct for content pages.
    void i18n.changeLanguage(code);
    if (persist) void storage.set(STORAGE_KEY, code);
    // Runtime UI localization: fetch a published locale from Storage (if any)
    // and re-render once its strings are registered.
    void ensureLocaleResources(code).then((added) => {
      if (added) void i18n.changeLanguage(code);
    });
  }, []);

  const available = useMemo(() => languages.map((l) => l.code), [languages]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const langs = await fetchLanguages();
      if (cancelled) return;
      setLanguages(langs);
      const persisted = await storage.get(STORAGE_KEY);
      if (explicitRef.current) return;
      const next = resolveLocale({
        persisted,
        device: deviceLanguage(),
        available: langs.map((l) => l.code),
      });
      if (!cancelled) apply(next, false);
    })();
    return () => {
      cancelled = true;
    };
  }, [apply]);

  const refreshLanguages = useCallback(async () => {
    setLanguages(await fetchLanguages());
  }, []);

  const setLocale = useCallback(
    (code: string, options?: { persist?: boolean }) => {
      // On web the URL prefix is the user's explicit locale and outranks the
      // device/persisted default; on native there is no address bar, so the
      // provider's resolution stays authoritative.
      if (Platform.OS === 'web') explicitRef.current = true;
      const normalized = available.includes(code) ? code : DEFAULT_LOCALE;
      apply(normalized, options?.persist ?? true);
    },
    [apply, available],
  );

  const value = useMemo<LocaleContextValue>(
    () => ({ locale, languages, availableLocales: available, setLocale, refreshLanguages }),
    [locale, languages, available, setLocale, refreshLanguages],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error('useLocale must be used within LocaleProvider');
  return ctx;
}
