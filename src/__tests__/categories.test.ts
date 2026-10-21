import en from '@/i18n/locales/en.json';
import es from '@/__tests__/fixtures/published-spanish.json';
import { QUEUE_CATEGORIES, getCategory } from '@/lib/constants/categories';

function lookup(locale: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, part) => {
    if (acc && typeof acc === 'object' && part in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[part];
    }
    return undefined;
  }, locale);
}

describe('queue categories', () => {
  it('has unique values and covers the 4 event additions', () => {
    const values = QUEUE_CATEGORIES.map((c) => c.value);
    expect(new Set(values).size).toBe(values.length);
    expect(values).toEqual(expect.arrayContaining(['sports', 'hobbies', 'business', 'community']));
  });

  it('resolves every labelKey in both locales', () => {
    for (const category of QUEUE_CATEGORIES) {
      expect(typeof lookup(en, category.labelKey)).toBe('string');
      expect(typeof lookup(es, category.labelKey)).toBe('string');
    }
  });

  it('ships an icon component for every category', () => {
    for (const category of QUEUE_CATEGORIES) {
      expect(category.icon).toBeTruthy();
    }
  });

  it('keeps stable stored values (no renames)', () => {
    expect(QUEUE_CATEGORIES.map((c) => c.value)).toEqual(
      expect.arrayContaining([
        'healthcare',
        'government',
        'finance',
        'education',
        'retail',
        'food',
        'entertainment',
        'transport',
        'customer_service',
        'other',
      ]),
    );
  });

  it('getCategory finds known values and tolerates unknown ones', () => {
    expect(getCategory('sports')?.labelKey).toBe('queue.category.sports');
    expect(getCategory('legacy_value')).toBeUndefined();
  });
});
