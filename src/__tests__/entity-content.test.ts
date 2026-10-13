import { resolveEntityContent, localizedEntityContent } from '@/lib/entity-content';
import { setCurrentLocale } from '@/lib/i18n/current';

const TRANSLATIONS = [
  {
    locale: 'en',
    name: 'Open Day',
    description: 'English desc',
    address: null,
    city: 'Gyumri',
    country: 'Armenia',
    country_code: 'AM',
    state_region: null,
    postcode: null,
  },
  {
    locale: 'ru',
    name: 'День открытых дверей',
    description: null,
    address: 'ул. Ленина 1',
    city: 'Гюмри',
    country: 'Армения',
    country_code: 'AM',
    state_region: null,
    postcode: null,
  },
];

describe('resolveEntityContent', () => {
  afterEach(() => setCurrentLocale('en'));

  it('prefers the requested locale per field and falls back to the source', () => {
    const ru = resolveEntityContent(TRANSLATIONS, 'ru', 'en');
    expect(ru.name).toBe('День открытых дверей');
    expect(ru.city).toBe('Гюмри');
    expect(ru.address).toBe('ул. Ленина 1');
    // The ru row has no description → the source row supplies it.
    expect(ru.description).toBe('English desc');
  });

  it('falls back entirely to the source for a locale without a row', () => {
    const de = resolveEntityContent(TRANSLATIONS, 'de', 'en');
    expect(de.name).toBe('Open Day');
    expect(de.city).toBe('Gyumri');
    expect(de.description).toBe('English desc');
  });

  it('tolerates a missing or malformed translations payload', () => {
    expect(resolveEntityContent(null, 'ru', 'en').name).toBeNull();
    expect(resolveEntityContent({ nope: true }, 'ru', 'en').name).toBeNull();
    expect(resolveEntityContent(TRANSLATIONS, 'ru', null).name).toBe('День открытых дверей');
  });

  it('localizedEntityContent uses the active UI locale', () => {
    setCurrentLocale('ru');
    expect(localizedEntityContent(TRANSLATIONS, 'en').name).toBe('День открытых дверей');
  });
});
