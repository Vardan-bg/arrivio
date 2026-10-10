import { DEFAULT_LOCALE } from '@/lib/i18n/languages';

/**
 * The active UI locale, mirrored here so navigation helpers can build
 * locale-prefixed URLs without importing the i18next singleton (a side-effect
 * import that would eagerly initialize i18n). `LocaleProvider` keeps it in sync.
 */
let current = DEFAULT_LOCALE;

export function setCurrentLocale(locale: string): void {
  current = locale || DEFAULT_LOCALE;
}

export function getCurrentLocale(): string {
  return current;
}
