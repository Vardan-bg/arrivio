import registry from '../../backend/src/shared/editorial-countries.json';
export * from '../../backend/src/shared/editorial';
export const EDITORIAL_COUNTRY_CODES = registry.countries.map((country) => country.code);

export function editorialCountryName(code: string, locale: string): string {
  // Some native runtimes omit DisplayNames; keep country-only locations readable.
  try {
    if (typeof Intl.DisplayNames === 'function') {
      const name = new Intl.DisplayNames([locale], { type: 'region' }).of(code);
      if (name && name !== code) return name;
    }
  } catch {
    // Unsupported locale/region data uses the same registry fallback.
  }
  return registry.countries.find((country) => country.code === code)?.name ?? code;
}
