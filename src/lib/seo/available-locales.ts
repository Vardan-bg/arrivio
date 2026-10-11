import { getExportLanguages } from '@/lib/i18n/build';
import { DEFAULT_LANGUAGES } from '@/lib/i18n/languages';

/**
 * Locales the site actually has pages for. During static export this is the
 * build-resolved set; on the client it is read from the serialized
 * `__seo_langs__` so hreflang/canonical stay identical to the prerendered HTML.
 * Falls back to the bundled static list only outside a build (offline/dev).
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
  if (build && build.length > 0) return build;
  return DEFAULT_LANGUAGES.map((l) => l.code);
}
