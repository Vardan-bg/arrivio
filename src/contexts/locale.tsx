import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';

import i18n from '@/i18n';
import { setCurrentLocale } from '@/lib/i18n/current';
import { DEFAULT_LOCALE, DEFAULT_LANGUAGES } from '@/lib/i18n/languages';
import { resolveLocale } from '@/lib/i18n/resolve-locale';

const STORAGE_KEY = 'arrivio.uiLocale';
const AVAILABLE = DEFAULT_LANGUAGES.map((l) => l.code);

function deviceLanguage(): string | null {
  try {
    return getLocales()[0]?.languageCode ?? null;
  } catch {
    return null;
  }
}

type LocaleContextValue = {
  /** Current UI locale (BCP-47 code). */
  locale: string;
  /** All locales the app can present. */
  availableLocales: string[];
  /**
   * Switch the UI locale. `persist` writes the AsyncStorage preference; URL-driven
   * public pages pass `false` so navigating /hy/... does not overwrite the user's
   * saved choice.
   */
  setLocale: (code: string, options?: { persist?: boolean }) => void;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: PropsWithChildren) {
  const [locale, setLocaleState] = useState(i18n.language || DEFAULT_LOCALE);

  const apply = useCallback((code: string, persist: boolean) => {
    setLocaleState(code);
    setCurrentLocale(code);
    // i18next falls back to `en` for locales we have no UI strings for; setting
    // the language anyway keeps `i18n.language`/dir correct for content pages.
    void i18n.changeLanguage(code);
    if (persist) void AsyncStorage.setItem(STORAGE_KEY, code);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const persisted = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
      const next = resolveLocale({
        persisted,
        device: deviceLanguage(),
        available: AVAILABLE,
      });
      if (!cancelled) apply(next, false);
    })();
    return () => {
      cancelled = true;
    };
  }, [apply]);

  const setLocale = useCallback(
    (code: string, options?: { persist?: boolean }) => {
      const normalized = AVAILABLE.includes(code) ? code : DEFAULT_LOCALE;
      apply(normalized, options?.persist ?? true);
    },
    [apply],
  );

  const value = useMemo<LocaleContextValue>(
    () => ({ locale, availableLocales: AVAILABLE, setLocale }),
    [locale, setLocale],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error('useLocale must be used within LocaleProvider');
  return ctx;
}
