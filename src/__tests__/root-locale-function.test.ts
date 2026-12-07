import {
  chooseRootLocale,
  normalizeLocaleTag,
  parseAcceptLanguage,
  readLocaleCookie,
  ROOT_LOCALE_FALLBACK,
  type RootLocaleConfig,
} from '../../functions/lib/root-locale';
import { onRequest, resetRootLocaleCache } from '../../functions/index';

const CONFIG: RootLocaleConfig = {
  defaultLocale: 'en',
  locales: ['de', 'en', 'es', 'ru', 'zh-CN'],
};

describe('root locale negotiation', () => {
  it('maps exact, base and regional tags onto exported codes', () => {
    expect(normalizeLocaleTag('ru', CONFIG.locales)).toBe('ru');
    expect(normalizeLocaleTag('ru-RU', CONFIG.locales)).toBe('ru');
    expect(normalizeLocaleTag('zh-Hant', CONFIG.locales)).toBe('zh-CN');
    expect(normalizeLocaleTag('zh-cn', CONFIG.locales)).toBe('zh-CN');
    expect(normalizeLocaleTag('fr', CONFIG.locales)).toBeNull();
    expect(normalizeLocaleTag(null, CONFIG.locales)).toBeNull();
  });

  it('orders Accept-Language by quality and ignores wildcards', () => {
    expect(
      parseAcceptLanguage('fr-CH, fr;q=0.9, en;q=0.8, de;q=0.7, *;q=0.5'),
    ).toEqual(['fr-ch', 'fr', 'en', 'de']);
    expect(parseAcceptLanguage(null)).toEqual([]);
  });

  it('reads a cookie value from the header', () => {
    expect(readLocaleCookie('a=1; attndio_lang=ru; b=2')).toBe('ru');
    expect(readLocaleCookie('attndio_lang=zh-CN')).toBe('zh-CN');
    expect(readLocaleCookie('other=1')).toBeNull();
    expect(readLocaleCookie(null)).toBeNull();
  });

  it('prefers the saved cookie, then the browser language, then the default', () => {
    expect(
      chooseRootLocale({ cookie: 'es', acceptLanguage: 'ru-RU,en;q=0.8', config: CONFIG }),
    ).toBe('es');
    expect(chooseRootLocale({ cookie: null, acceptLanguage: 'ru-RU,en;q=0.8', config: CONFIG }))
      .toBe('ru');
    expect(chooseRootLocale({ cookie: 'bogus', acceptLanguage: 'de-DE', config: CONFIG })).toBe(
      'de',
    );
    expect(chooseRootLocale({ cookie: null, acceptLanguage: 'fr-FR', config: CONFIG })).toBe('en');
    expect(
      chooseRootLocale({ cookie: null, acceptLanguage: null, config: ROOT_LOCALE_FALLBACK }),
    ).toBe('en');
  });
});

describe('Cloudflare root Function', () => {
  const makeContext = (options: {
    path?: string;
    method?: string;
    cookie?: string;
    acceptLanguage?: string;
    locales?: string[];
  }) => {
    let nextCalls = 0;
    const context = {
      request: new Request(`https://attnd.io${options.path ?? '/'}`, {
        method: options.method ?? 'GET',
        headers: {
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...(options.acceptLanguage ? { 'accept-language': options.acceptLanguage } : {}),
        },
      }),
      env: {
        ASSETS: {
          fetch: async () =>
            new Response(
              JSON.stringify({
                default: 'en',
                locales: options.locales ?? ['de', 'en', 'es', 'ru'],
              }),
              { headers: { 'content-type': 'application/json' } },
            ),
        },
      },
      next: async () => {
        nextCalls += 1;
        return new Response('next');
      },
    };
    return { context, calls: () => nextCalls };
  };

  beforeEach(() => resetRootLocaleCache());

  it('redirects / temporarily to the negotiated language and preserves the query', async () => {
    const { context } = makeContext({
      path: '/?utm=launch',
      acceptLanguage: 'ru-RU,ru;q=0.9,en;q=0.8',
    });
    const response = await onRequest(context);
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/ru/?utm=launch');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('vary')).toContain('Accept-Language');
  });

  it('lets the saved cookie override the browser language', async () => {
    const { context } = makeContext({ cookie: 'attndio_lang=es', acceptLanguage: 'ru' });
    const response = await onRequest(context);
    expect(response.headers.get('location')).toBe('/es/');
  });

  it('passes every other path through to the static site', async () => {
    const { context, calls } = makeContext({ path: '/en/features', acceptLanguage: 'ru' });
    const response = await onRequest(context);
    expect(await response.text()).toBe('next');
    expect(calls()).toBe(1);
  });
});
