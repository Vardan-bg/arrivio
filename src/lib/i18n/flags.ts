// Windows/Chrome do not render regional-indicator flag emoji, so use small flag
// images keyed by a representative ISO country per language.
const CC: Record<string, string> = {
  en: 'gb', 'zh-CN': 'cn', hi: 'in', es: 'es', ar: 'sa', fr: 'fr', bn: 'bd', pt: 'pt',
  id: 'id', ur: 'pk', ru: 'ru', de: 'de', ja: 'jp', vi: 'vn', tr: 'tr', ko: 'kr', it: 'it',
  th: 'th', fa: 'ir', pl: 'pl', nl: 'nl', sv: 'se', da: 'dk', no: 'no', fi: 'fi', he: 'il',
  cs: 'cz', ro: 'ro', uk: 'ua', ms: 'my', fil: 'ph', sw: 'ke', ta: 'in', te: 'in', mr: 'in',
  gu: 'in', kn: 'in', ha: 'ng', am: 'et', hu: 'hu', el: 'gr', hy: 'am',
};

/** Languages pinned to the top of the dropdown (broad reach / project default). */
export const POPULAR_LANGUAGES = ['en', 'hy', 'ru', 'es', 'fr', 'ar', 'de'];

export type FlagSize = 'w20' | 'w40' | 'w80' | 'w160';

export function flagUrl(code: string, size: FlagSize = 'w20'): string | null {
  const cc = CC[code];
  return cc ? `https://flagcdn.com/${size}/${cc}.png` : null;
}
