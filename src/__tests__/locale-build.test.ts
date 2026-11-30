import en from '@/i18n/locales/en.json';

jest.mock('@/lib/public/entities', () => ({ listLanguages: jest.fn() }));

const originalFetch = global.fetch;
const originalUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const originalFallback = process.env.SEO_ALLOW_FALLBACK;
let fetchMock: jest.Mock;
let listLanguages: jest.Mock;

beforeEach(() => {
  jest.resetModules();
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://locales.attndio.test';
  delete process.env.SEO_ALLOW_FALLBACK;
  listLanguages = jest.requireMock('@/lib/public/entities').listLanguages;
  listLanguages.mockResolvedValue([
    { code: 'en', enabled: true },
    { code: 'es', enabled: true },
  ]);
  fetchMock = jest.fn();
  global.fetch = fetchMock;
});

afterEach(() => {
  global.fetch = originalFetch;
  if (originalUrl === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  else process.env.EXPO_PUBLIC_SUPABASE_URL = originalUrl;
  if (originalFallback === undefined) delete process.env.SEO_ALLOW_FALLBACK;
  else process.env.SEO_ALLOW_FALLBACK = originalFallback;
});

it('exports Spanish from its existing published file with English fallback for newer strings', async () => {
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    status: 200,
    json: async () =>
      url.endsWith('manifest.json')
        ? {
            languages: {
              es: { version: 'published-before-removal', file: 'es.published-before-removal.json' },
            },
          }
        : { common: { save: 'Guardar publicado', appName: 'Arrivio' } },
  }));
  const build = jest.requireActual<typeof import('@/lib/i18n/build')>('@/lib/i18n/build');
  expect(await build.resolveBuildLanguages()).toEqual(['en', 'es']);
  expect(fetchMock).toHaveBeenCalledWith(
    'https://locales.attndio.test/storage/v1/object/public/locales/es.published-before-removal.json',
  );
  expect(build.getBuildInstance('es')?.t('common.save')).toBe('Guardar publicado');
  expect(build.getBuildInstance('es')?.t('common.appName')).toBe('attnd.io');
  expect(build.getBuildInstance('es')?.t('common.cancel')).toBe(en.common.cancel);
});

it('does not export enabled Spanish without a publication', async () => {
  fetchMock.mockResolvedValue({ status: 404 });
  const build = jest.requireActual<typeof import('@/lib/i18n/build')>('@/lib/i18n/build');
  expect(await build.resolveBuildLanguages()).toEqual(['en']);
  expect(build.getBuildInstance('es')).toBeNull();
});

it('does not export disabled Spanish even when its published file remains stored', async () => {
  listLanguages.mockResolvedValue([
    { code: 'en', enabled: true },
    { code: 'es', enabled: false },
  ]);
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ languages: { es: { version: 'v1', file: 'es.v1.json' } } }),
  });
  const build = jest.requireActual<typeof import('@/lib/i18n/build')>('@/lib/i18n/build');
  expect(await build.resolveBuildLanguages()).toEqual(['en']);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('fails the build if the advertised Spanish publication cannot be loaded', async () => {
  fetchMock.mockImplementation(async (url: string) =>
    url.endsWith('manifest.json')
      ? {
          ok: true,
          status: 200,
          json: async () => ({ languages: { es: { version: 'v1', file: 'es.v1.json' } } }),
        }
      : { ok: false, status: 404 },
  );
  const build = jest.requireActual<typeof import('@/lib/i18n/build')>('@/lib/i18n/build');
  await expect(build.resolveBuildLanguages()).rejects.toThrow('missing UI resources for "es"');
});

it('translates SEO article copy and keeps English when a locale lacks it', async () => {
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    status: 200,
    json: async () =>
      url.endsWith('manifest.json')
        ? { languages: { es: { version: 'v1', file: 'es.v1.json' } } }
        : { best: { articles: { 'queue-management-2027': { h1: 'Mejores apps de colas' } } } },
  }));
  const build = jest.requireActual<typeof import('@/lib/i18n/build')>('@/lib/i18n/build');
  expect(await build.resolveBuildLanguages()).toEqual(['en', 'es']);
  expect(build.getBuildInstance('es')?.t('best.articles.queue-management-2027.h1')).toBe(
    'Mejores apps de colas',
  );
  expect(build.getBuildInstance('es')?.t('best.articles.queue-management-2027.title')).toBe(
    en.best.articles['queue-management-2027'].title,
  );
});

it('bundles only the English fallback at runtime', () => {
  const { resources, supportedLanguages } = jest.requireActual<typeof import('@/i18n')>('@/i18n');
  expect(supportedLanguages).toEqual(['en']);
  expect(Object.keys(resources)).toEqual(['en']);
});
