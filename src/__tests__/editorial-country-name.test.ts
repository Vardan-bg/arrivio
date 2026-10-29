import { editorialCountryName } from '@/lib/editorial';

afterEach(() => jest.restoreAllMocks());

it('preserves localized country names when DisplayNames is available', () => {
  expect(editorialCountryName('DE', 'es')).toBe('Alemania');
});

it('falls back to the registry when the locale cannot be used', () => {
  expect(editorialCountryName('AM', 'invalid_locale')).toBe('Armenia');
});

it.each([undefined, 'AM'])('uses the registry when DisplayNames returns %s', (name) => {
  jest.spyOn(Intl.DisplayNames.prototype, 'of').mockReturnValue(name);
  expect(editorialCountryName('AM', 'en')).toBe('Armenia');
});

it('preserves an unknown country code when no country name is available', () => {
  jest.spyOn(Intl.DisplayNames.prototype, 'of').mockReturnValue(undefined);
  expect(editorialCountryName('ZZ', 'en')).toBe('ZZ');
});
