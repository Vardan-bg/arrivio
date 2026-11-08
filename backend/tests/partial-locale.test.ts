import { expect, it } from 'vitest';
import { partialLocale, pathKey } from '../src/lib/translate';
it('omits missing nested keys rather than marking English fallback as translated', () => {
  expect(
    partialLocale(
      { common: { hello: 'Hello', setup: 'Setup' }, missing: { value: 'Next' } },
      new Map([[pathKey(['common', 'hello']), 'Բարև']]),
    ),
  ).toEqual({ common: { hello: 'Բարև' } });
});
