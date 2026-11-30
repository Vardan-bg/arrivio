import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { flattenLocale, isTranslatableLeaf, readEnglishLocale } from '../src/lib/translate';

/**
 * The API reads a packaged copy of the app's English locale, because releases
 * ship only `backend/dist`. If that copy drifts from `src/i18n/locales/en.json`
 * the translation pipeline silently works from an old source (it once reported
 * 2826/2826 strings while en.json already had 3127).
 */
const repoLocalePath = resolve(process.cwd(), '..', 'src/i18n/locales/en.json');

describe('packaged English locale', () => {
  it('matches the repository en.json', () => {
    const repo = JSON.parse(readFileSync(repoLocalePath, 'utf8')) as Record<string, unknown>;
    expect(readEnglishLocale()).toEqual(repo);
  });

  it('carries the current translatable surface', () => {
    const leaves = flattenLocale(readEnglishLocale()).filter(isTranslatableLeaf);
    expect(leaves.length).toBeGreaterThan(3000);
    expect(leaves.some((leaf) => leaf.path[0] === 'best')).toBe(true);
  });
});
