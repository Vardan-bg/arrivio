import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from '@/i18n/locales/en.json';
import es from '@/i18n/locales/es.json';

export const resources = {
  en: { translation: en },
  es: { translation: es },
} as const;

export const supportedLanguages = Object.keys(resources);

const deviceLanguage = getLocales()[0]?.languageCode ?? 'en';

// eslint-disable-next-line import/no-named-as-default-member -- i18next's documented usage is `i18n.use(...)` on the default instance
void i18n.use(initReactI18next).init({
  resources,
  lng: supportedLanguages.includes(deviceLanguage) ? deviceLanguage : 'en',
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false, // React already escapes output
  },
  returnNull: false,
});

export default i18n;
