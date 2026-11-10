import { describe, expect, it } from 'vitest';

import { slimLocaleFailures } from '../src/lib/aiJobs';

/** Persisted progress keeps the diagnostic fields plus the bounded rejected
 *  candidate (`previous`): the admin Fix dialog offers it as the starting
 *  point for a manual edit. Polling egress protection lives in the API layer
 *  (`clientJob` in routes/ai-jobs compacts per-key records from responses),
 *  not in the stored row. */
describe('slimLocaleFailures', () => {
  const failures = {
    'common.open': {
      category: 'untranslated' as const,
      issue: 'untranslated Latin words: web',
      previous: 'web բացել',
      attempts: 2,
      providers: [{ provider: 'gemini', model: 'test' }],
      promptVersion: 1,
      updatedAt: '2026-11-10T00:00:00.000Z',
    },
  };

  it('keeps previous alongside the diagnostic fields', () => {
    const slim = slimLocaleFailures(failures);
    expect(slim?.['common.open']).toEqual(failures['common.open']);
    expect(slim?.['common.open'].previous).toBe('web բացել');
  });

  it('bounds an over-long rejected candidate', () => {
    const long = { ...failures['common.open'], previous: 'x'.repeat(500) };
    const slim = slimLocaleFailures({ 'common.open': long });
    expect(slim?.['common.open'].previous).toHaveLength(300);
    // The in-memory source object is not mutated.
    expect(long.previous).toHaveLength(500);
  });

  it('passes undefined through', () => {
    expect(slimLocaleFailures(undefined)).toBeUndefined();
  });
});
