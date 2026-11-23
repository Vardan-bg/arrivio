import { lhref, pathInArea } from '@/lib/i18n/href';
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
    expect(lhref('/(app)/user')).toBe('/en/');
  });

  it('translates legacy /(app)/... and /attendance/... paths', () => {
    setCurrentLocale('ru');
    expect(lhref('/(app)/user/queues/x')).toBe('/ru/queues/x');
    expect(lhref('/(app)/user/browse/org/o1')).toBe('/ru/browse/org/o1');
    expect(lhref('/(app)/owner/queues/q1')).toBe('/ru/owner/queues/q1');
    expect(lhref('/attendance/evt-1')).toBe('/ru/events/evt-1');
  });

  it('honours an explicit locale (prerendered pages pass the URL locale)', () => {
    setCurrentLocale('en');
    expect(lhref('/events/e1', 'ru')).toBe('/ru/events/e1');
    expect(lhref('/queues/q1', 'hy')).toBe('/hy/queues/q1');
    expect(lhref('/(app)/user/queues/x', 'de')).toBe('/de/queues/x');
    // An explicit locale wins over the client-only mirror.
    setCurrentLocale('hy');
    expect(lhref('/browse/food', 'ru')).toBe('/ru/browse/food');
  });

  it('falls back to the default locale when unset', () => {
    setCurrentLocale('');
    expect(lhref('/queues/x')).toBe('/en/queues/x');
  });
});

describe('pathInArea', () => {
  afterEach(() => setCurrentLocale('en'));

  it('matches the area with or without the locale prefix', () => {
    setCurrentLocale('hy');
    expect(pathInArea('/hy/owner', 'owner')).toBe(true);
    expect(pathInArea('/hy/owner/queues/q1/manage', 'owner')).toBe(true);
    expect(pathInArea('/owner/queues/q1', 'owner')).toBe(true);
    expect(pathInArea('/hy/organizations/o1', 'organizations')).toBe(true);
    expect(pathInArea('/hy/operator', 'owner')).toBe(false);
    expect(pathInArea('/hy/user', 'owner')).toBe(false);
  });

  it('is boundary-aware', () => {
    expect(pathInArea('/en/owners', 'owner')).toBe(false);
    expect(pathInArea('/ownerish', 'owner')).toBe(false);
  });
});
