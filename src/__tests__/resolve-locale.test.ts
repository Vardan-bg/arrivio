import { normalizeLocale, resolveLocale } from '@/lib/i18n/resolve-locale';

const AVAILABLE = ['en', 'es', 'hy', 'ru', 'zh-CN'];

describe('normalizeLocale', () => {
  it('matches exact codes case-insensitively', () => {
    expect(normalizeLocale('EN', AVAILABLE)).toBe('en');
    expect(normalizeLocale('zh-cn', AVAILABLE)).toBe('zh-CN');
  });

  it('falls back to the base language', () => {
    expect(normalizeLocale('en-US', AVAILABLE)).toBe('en');
    expect(normalizeLocale('ru-RU', AVAILABLE)).toBe('ru');
  });

  it('maps Chinese variants onto the one registry entry', () => {
    expect(normalizeLocale('zh', AVAILABLE)).toBe('zh-CN');
    expect(normalizeLocale('zh-Hant', AVAILABLE)).toBe('zh-CN');
  });

  it('returns null for unknown or empty tags', () => {
    expect(normalizeLocale('de', AVAILABLE)).toBeNull();
    expect(normalizeLocale('', AVAILABLE)).toBeNull();
    expect(normalizeLocale(null, AVAILABLE)).toBeNull();
  });
});

describe('resolveLocale', () => {
  it('prefers the URL locale over everything else', () => {
    expect(
      resolveLocale({ urlLocale: 'hy', persisted: 'es', device: 'ru', available: AVAILABLE }),
    ).toBe('hy');
  });

  it('falls back through persisted then account then device', () => {
    expect(
      resolveLocale({ persisted: 'es', profile: 'hy', device: 'ru', available: AVAILABLE }),
    ).toBe('es');
    expect(resolveLocale({ profile: 'hy', device: 'ru', available: AVAILABLE })).toBe('hy');
    expect(resolveLocale({ device: 'ru', available: AVAILABLE })).toBe('ru');
  });

  it('ignores unsupported values and uses the English fallback', () => {
    expect(
      resolveLocale({ persisted: 'de', profile: 'fr', device: 'it', available: AVAILABLE }),
    ).toBe('en');
  });
});
