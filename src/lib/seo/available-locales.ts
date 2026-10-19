import { getExportLanguages } from '@/lib/i18n/build';

/**
 * Locales the site actually has pages for. During static export this is the
 * build-resolved set; on the client it is read from the serialized
 * `__seo_langs__` so hreflang/canonical stay identical to the prerendered HTML.
 * Falls back to an empty set outside a build; callers treat a missing set as
 * default-locale-only rather than advertising every enabled language.
 */
export function availableLocales(): string[] {
  if (typeof document !== 'undefined') {
    const el = document.getElementById('__seo_langs__');
    if (el?.textContent) {
      try {
        const parsed = JSON.parse(el.textContent) as unknown;
        if (Array.isArray(parsed) && parsed.length > 0) return parsed as string[];
      } catch {
        /* fall through */
      }
    }
  }
  const build = getExportLanguages();
  return build && build.length > 0 ? build : [];
}
