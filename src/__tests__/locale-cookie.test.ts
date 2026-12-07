import { Platform } from 'react-native';

import { setLocaleCookie } from '@/lib/i18n/locale-cookie';

type CookieDocument = { cookie: string };

function installWebGlobals(cookie = ''): CookieDocument {
  const doc: CookieDocument = { cookie };
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
  Object.defineProperty(globalThis, 'window', {
    value: { location: { protocol: 'https:' } },
    configurable: true,
  });
  return doc;
}

describe('setLocaleCookie', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'web');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(globalThis, 'document');
    Reflect.deleteProperty(globalThis, 'window');
  });

  it('writes a first-party one-year cookie for the selected language', () => {
    const doc = installWebGlobals();
    setLocaleCookie('es');
    expect(doc.cookie).toContain('attndio_lang=es');
    expect(doc.cookie).toContain('Path=/');
    expect(doc.cookie).toContain('Max-Age=31536000');
    expect(doc.cookie).toContain('SameSite=Lax');
    expect(doc.cookie).toContain('Secure');
  });

  it('keeps an existing value untouched', () => {
    const doc = installWebGlobals('attndio_lang=ru');
    setLocaleCookie('ru');
    expect(doc.cookie).toBe('attndio_lang=ru');
  });

  it('is a no-op outside the web', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const doc = installWebGlobals();
    setLocaleCookie('ru');
    expect(doc.cookie).toBe('');
  });
});
