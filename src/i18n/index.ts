import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from '@/i18n/locales/en.json';

export const resources = {
  en: { translation: en },
} as const;

// UI locales we actually ship strings for. Content locales (the 40-language
// registry) are broader; unsupported UI locales fall back to `en`.
export const supportedLanguages = Object.keys(resources);

// Guarded: `expo export` renders in Node where `getLocales()` may be empty.
function deviceLanguage(): string {
  try {
    return getLocales()[0]?.languageCode ?? 'en';
  } catch {
    return 'en';
  }
}

type InjectedLocale = { code: string; data: Record<string, unknown> };

/**
 * Prerendered locale pages load `/_i18n/<code>.js` before the app bundle (see
 * `generate-web-seo.mjs`). Using those strings for the first client render is
 * what makes hydration match the translated static HTML; without it every
 * non-English page re-rendered from the English bundle and logged React #418.
 */
function injectedLocale(): InjectedLocale | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const segment = window.location.pathname.split('/')[1] ?? '';
  const injected = (globalThis as { __ATTNDIO_LOCALE__?: unknown }).__ATTNDIO_LOCALE__;
  if (!injected || typeof injected !== 'object') return null;
  const { code, data } = injected as { code?: unknown; data?: unknown };
  if (typeof code !== 'string' || !data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }
  if (code.toLowerCase() !== segment.toLowerCase()) return null;
  return { code, data: data as Record<string, unknown> };
}

const injected = injectedLocale();
const device = deviceLanguage();
const initialLanguage =
  injected?.code ?? (supportedLanguages.includes(device) ? device : 'en');

const initialResources = injected
  ? { ...resources, [injected.code]: { translation: injected.data } }
  : resources;

// eslint-disable-next-line import/no-named-as-default-member -- i18next's documented usage is `i18n.use(...)` on the default instance
void i18n.use(initReactI18next).init({
  resources: initialResources as typeof resources,
  lng: initialLanguage,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false, // React already escapes output
  },
  returnNull: false,
});

export default i18n;
