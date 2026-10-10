import { POPULAR_LANGUAGES, flagUrl } from '@/lib/i18n/flags';

describe('flagUrl', () => {
  it('maps known language codes to flag images', () => {
    expect(flagUrl('en')).toBe('https://flagcdn.com/w20/gb.png');
    expect(flagUrl('hy')).toBe('https://flagcdn.com/w20/am.png');
    expect(flagUrl('hy', 'w40')).toBe('https://flagcdn.com/w40/am.png');
  });

  it('returns null for unknown codes', () => {
    expect(flagUrl('xx')).toBeNull();
  });
});

describe('POPULAR_LANGUAGES', () => {
  it('pins the project default and common languages', () => {
    expect(POPULAR_LANGUAGES[0]).toBe('en');
    expect(POPULAR_LANGUAGES).toEqual(expect.arrayContaining(['hy', 'ru']));
  });
});
