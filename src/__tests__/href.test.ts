import { lhref } from '@/lib/i18n/href';
import { setCurrentLocale } from '@/lib/i18n/current';

describe('lhref', () => {
  afterEach(() => setCurrentLocale('en'));

  it('prefixes a locale-less path with the current locale', () => {
    setCurrentLocale('hy');
    expect(lhref('/queues/abc')).toBe('/hy/queues/abc');
    expect(lhref('/browse/government')).toBe('/hy/browse/government');
  });

  it('maps the legacy /(app)/user home to the localized root', () => {
    setCurrentLocale('en');
    expect(lhref('/(app)/user')).toBe('/en');
  });

  it('translates legacy /(app)/user/... paths', () => {
    setCurrentLocale('ru');
    expect(lhref('/(app)/user/queues/x')).toBe('/ru/queues/x');
    expect(lhref('/(app)/user/browse/org/o1')).toBe('/ru/browse/org/o1');
  });

  it('translates /attendance/:id to the localized /events/:id', () => {
    setCurrentLocale('es');
    expect(lhref('/attendance/evt-1')).toBe('/es/events/evt-1');
  });

  it('falls back to the default locale when unset', () => {
    setCurrentLocale('');
    expect(lhref('/queues/x')).toBe('/en/queues/x');
  });
});
