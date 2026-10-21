import { runtimeCodes } from '@/contexts/locale';
import { DEFAULT_LANGUAGES } from '@/lib/i18n/languages';

describe('runtime locale set', () => {
  it('includes bundled and published languages but not enabled-only rows', () => {
    const languages = DEFAULT_LANGUAGES.filter((language) =>
      ['en', 'es', 'de', 'hy'].includes(language.code),
    );

    expect(runtimeCodes(languages, ['de'])).toEqual(['en', 'de']);
    // No manifest: only bundled locales are runtime-capable.
    expect(runtimeCodes(languages, null)).toEqual(['en']);
  });

  it('treats Spanish as a regular published locale and respects its enabled state', () => {
    const languages = DEFAULT_LANGUAGES.filter((language) => ['en', 'es'].includes(language.code));
    expect(runtimeCodes(languages, ['es'])).toEqual(['en', 'es']);
    expect(runtimeCodes(languages, [])).toEqual(['en']);
    expect(
      runtimeCodes(
        languages.map((language) => ({ ...language, enabled: language.code === 'en' })),
        ['es'],
      ),
    ).toEqual(['en']);
  });
});
