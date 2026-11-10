import { describe, expect, it } from 'vitest';

import { slimLocaleFailures } from '../src/lib/aiJobs';

/** The egress fix hinges on this invariant: persisted running progress must
 * never carry the rejected candidate strings (`previous`), while the in-memory
 * / input.localeCheckpoint copy keeps them for the repair pass. */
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

  it('drops previous but keeps the diagnostic fields', () => {
    const slim = slimLocaleFailures(failures);
    expect(slim?.['common.open']).toEqual({
      category: 'untranslated',
      issue: 'untranslated Latin words: web',
      attempts: 2,
      providers: [{ provider: 'gemini', model: 'test' }],
      promptVersion: 1,
      updatedAt: '2026-11-10T00:00:00.000Z',
    });
    expect(slim?.['common.open']).not.toHaveProperty('previous');
    // The source object is not mutated — repair still sees the candidate.
    expect(failures['common.open'].previous).toBe('web բացել');
  });

  it('passes undefined through', () => {
    expect(slimLocaleFailures(undefined)).toBeUndefined();
  });
});
