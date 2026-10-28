export type Language = {
  code: string; // BCP-47 tag, e.g. 'en', 'zh-CN', 'hy'
  englishName: string;
  nativeName: string;
  flag: string; // emoji, display only
  rtl: boolean;
  /** Registry availability; undefined on the bundled static fallback = enabled. */
  enabled?: boolean;
};

/**
 * Canonical default language set, shared by the UI, the seed migration and the
 * SEO build. The DB `languages` table is the runtime source of truth (admins can
 * add/disable), but shipping the list here keeps the switcher and static export
 * working offline and without a database round-trip.
 */
export const DEFAULT_LANGUAGES: Language[] = [
  { code: 'en', englishName: 'English', nativeName: 'English', flag: '🇬🇧', rtl: false },
  { code: 'zh-CN', englishName: 'Chinese (Simplified)', nativeName: '中文 (简体)', flag: '🇨🇳', rtl: false },
  { code: 'hi', englishName: 'Hindi', nativeName: 'हिन्दी', flag: '🇮🇳', rtl: false },
  { code: 'es', englishName: 'Spanish', nativeName: 'Español', flag: '🇪🇸', rtl: false },
  { code: 'ar', englishName: 'Arabic', nativeName: 'العربية', flag: '🇸🇦', rtl: true },
  { code: 'fr', englishName: 'French', nativeName: 'Français', flag: '🇫🇷', rtl: false },
  { code: 'bn', englishName: 'Bengali', nativeName: 'বাংলা', flag: '🇧🇩', rtl: false },
  { code: 'pt', englishName: 'Portuguese', nativeName: 'Português', flag: '🇵🇹', rtl: false },
  { code: 'id', englishName: 'Indonesian', nativeName: 'Bahasa Indonesia', flag: '🇮🇩', rtl: false },
  { code: 'ur', englishName: 'Urdu', nativeName: 'اردو', flag: '🇵🇰', rtl: true },
  { code: 'ru', englishName: 'Russian', nativeName: 'Русский', flag: '🇷🇺', rtl: false },
  { code: 'de', englishName: 'German', nativeName: 'Deutsch', flag: '🇩🇪', rtl: false },
  { code: 'ja', englishName: 'Japanese', nativeName: '日本語', flag: '🇯🇵', rtl: false },
  { code: 'vi', englishName: 'Vietnamese', nativeName: 'Tiếng Việt', flag: '🇻🇳', rtl: false },
  { code: 'tr', englishName: 'Turkish', nativeName: 'Türkçe', flag: '🇹🇷', rtl: false },
  { code: 'ko', englishName: 'Korean', nativeName: '한국어', flag: '🇰🇷', rtl: false },
  { code: 'it', englishName: 'Italian', nativeName: 'Italiano', flag: '🇮🇹', rtl: false },
  { code: 'th', englishName: 'Thai', nativeName: 'ไทย', flag: '🇹🇭', rtl: false },
  { code: 'fa', englishName: 'Persian', nativeName: 'فارسی', flag: '🇮🇷', rtl: true },
  { code: 'pl', englishName: 'Polish', nativeName: 'Polski', flag: '🇵🇱', rtl: false },
  { code: 'nl', englishName: 'Dutch', nativeName: 'Nederlands', flag: '🇳🇱', rtl: false },
  { code: 'sv', englishName: 'Swedish', nativeName: 'Svenska', flag: '🇸🇪', rtl: false },
  { code: 'da', englishName: 'Danish', nativeName: 'Dansk', flag: '🇩🇰', rtl: false },
  { code: 'no', englishName: 'Norwegian', nativeName: 'Norsk', flag: '🇳🇴', rtl: false },
  { code: 'fi', englishName: 'Finnish', nativeName: 'Suomi', flag: '🇫🇮', rtl: false },
  { code: 'he', englishName: 'Hebrew', nativeName: 'עברית', flag: '🇮🇱', rtl: true },
  { code: 'cs', englishName: 'Czech', nativeName: 'Čeština', flag: '🇨🇿', rtl: false },
  { code: 'ro', englishName: 'Romanian', nativeName: 'Română', flag: '🇷🇴', rtl: false },
  { code: 'uk', englishName: 'Ukrainian', nativeName: 'Українська', flag: '🇺🇦', rtl: false },
  { code: 'ms', englishName: 'Malay', nativeName: 'Bahasa Melayu', flag: '🇲🇾', rtl: false },
  { code: 'fil', englishName: 'Filipino', nativeName: 'Filipino', flag: '🇵🇭', rtl: false },
  { code: 'sw', englishName: 'Swahili', nativeName: 'Kiswahili', flag: '🇰🇪', rtl: false },
  { code: 'ta', englishName: 'Tamil', nativeName: 'தமிழ்', flag: '🇮🇳', rtl: false },
  { code: 'te', englishName: 'Telugu', nativeName: 'తెలుగు', flag: '🇮🇳', rtl: false },
  { code: 'mr', englishName: 'Marathi', nativeName: 'मराठी', flag: '🇮🇳', rtl: false },
  { code: 'gu', englishName: 'Gujarati', nativeName: 'ગુજરાતી', flag: '🇮🇳', rtl: false },
  { code: 'kn', englishName: 'Kannada', nativeName: 'ಕನ್ನಡ', flag: '🇮🇳', rtl: false },
  { code: 'ha', englishName: 'Hausa', nativeName: 'Hausa', flag: '🇳🇬', rtl: false },
  { code: 'am', englishName: 'Amharic', nativeName: 'አማርኛ', flag: '🇪🇹', rtl: false },
  { code: 'hu', englishName: 'Hungarian', nativeName: 'Magyar', flag: '🇭🇺', rtl: false },
  { code: 'el', englishName: 'Greek', nativeName: 'Ελληνικά', flag: '🇬🇷', rtl: false },
  { code: 'hy', englishName: 'Armenian', nativeName: 'Հայերեն', flag: '🇦🇲', rtl: false },
];

export const DEFAULT_LOCALE = 'en';

export function findLanguage(code: string, list: Language[] = DEFAULT_LANGUAGES): Language | undefined {
  return list.find((l) => l.code.toLowerCase() === code.toLowerCase());
}

export function isRtl(code: string, list: Language[] = DEFAULT_LANGUAGES): boolean {
  return findLanguage(code, list)?.rtl ?? false;
}
