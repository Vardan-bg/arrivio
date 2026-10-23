import { runtimeCodes } from '@/contexts/locale';
import { DEFAULT_LANGUAGES } from '@/lib/i18n/languages';

jest.mock('@/i18n', () => ({
  __esModule: true,
  default: { addResourceBundle: jest.fn() },
  supportedLanguages: ['en'],
}));
jest.mock('@/lib/storage', () => ({
  storage: { get: jest.fn(), set: jest.fn() },
}));

const originalFetch = global.fetch;
const originalUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const manifestKey = 'attndio.i18n.manifest';
let values: Map<string, string>;
let fetchMock: jest.Mock;
let storage: typeof import('@/lib/storage').storage;

function manifest(codes: string[]) {
  return {
    version: codes.join('-'),
    generatedAt: new Date().toISOString(),
    languages: Object.fromEntries(
      codes.map((code) => [code, { version: 'v1', file: `${code}.v1.json` }]),
    ),
  };
}

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  storage = jest.requireMock('@/lib/storage').storage;
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://locales.attndio.test';
  values = new Map();
  jest.mocked(storage.get).mockImplementation(async (key) => values.get(key) ?? null);
  jest.mocked(storage.set).mockImplementation(async (key, value) => {
    values.set(key, value);
  });
  fetchMock = jest.fn();
  global.fetch = fetchMock;
});

afterEach(() => {
  global.fetch = originalFetch;
  if (originalUrl === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  else process.env.EXPO_PUBLIC_SUPABASE_URL = originalUrl;
});

it('restores published locales after disable then enable within the manifest cache TTL', async () => {
  const runtime = jest.requireActual<typeof import('@/lib/i18n/runtime')>('@/lib/i18n/runtime');
  const registry = DEFAULT_LANGUAGES.filter((language) =>
    ['en', 'es', 'hy', 'fr'].includes(language.code),
  );
  let current = manifest(['es', 'hy', 'fr']);
  // Simulate an intermediary retaining the manifest from the disabled state.
  // Only a fresh URL and bypassed browser cache can retrieve the latest object.
  const stale = manifest([]);
  fetchMock.mockImplementation(async (input: string, options?: RequestInit) => ({
    ok: true,
    json: async () =>
      input.includes('?refresh=') && options?.cache === 'no-store' ? current : stale,
  }));

  expect(runtimeCodes(registry, await runtime.getPublishedLocaleCodes({ fresh: true }))).toEqual([
    'en',
    'es',
    'fr',
    'hy',
  ]);
  current = manifest([]);
  const disabled = registry.map((language) => ({ ...language, enabled: language.code === 'en' }));
  expect(runtimeCodes(disabled, await runtime.getPublishedLocaleCodes({ fresh: true }))).toEqual([
    'en',
  ]);
  current = manifest(['es', 'hy', 'fr']);
  expect(runtimeCodes(registry, await runtime.getPublishedLocaleCodes({ fresh: true }))).toEqual([
    'en',
    'es',
    'fr',
    'hy',
  ]);
  // A following ordinary read must use the restored snapshot, not the disabled one.
  expect(await runtime.getPublishedLocaleCodes()).toEqual(['es', 'hy', 'fr']);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it('keeps ordinary reads cached and forces admin refreshes past both caches', async () => {
  values.set(manifestKey, JSON.stringify({ at: Date.now(), manifest: manifest([]) }));
  fetchMock.mockResolvedValue({ ok: true, json: async () => manifest(['hy']) });
  const runtime = jest.requireActual<typeof import('@/lib/i18n/runtime')>('@/lib/i18n/runtime');

  expect(await runtime.getPublishedLocaleCodes()).toEqual([]);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(await runtime.getPublishedLocaleCodes({ fresh: true })).toEqual(['hy']);
  expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/manifest\.json\?refresh=\d+$/), {
    cache: 'no-store',
  });
});

it('finishes persisting the fresh manifest before reporting new locales to callers', async () => {
  fetchMock.mockResolvedValue({ ok: true, json: async () => manifest(['hy']) });
  let finishWrite!: () => void;
  jest.mocked(storage.set).mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finishWrite = resolve;
      }),
  );
  const runtime = jest.requireActual<typeof import('@/lib/i18n/runtime')>('@/lib/i18n/runtime');
  let completed = false;
  const pending = runtime.getPublishedLocaleCodes({ fresh: true }).then((codes) => {
    completed = true;
    return codes;
  });
  // Flush the fetch and JSON promises; persistence deliberately remains pending.
  for (let step = 0; step < 5; step++) await Promise.resolve();
  expect(storage.set).toHaveBeenCalled();
  expect(completed).toBe(false);
  finishWrite();
  expect(await pending).toEqual(['hy']);
});

it('loads the existing published Spanish resource instead of a bundled copy', async () => {
  const spanish = { common: { save: 'Guardar publicado' } };
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => (url.endsWith('es.v1.json') ? spanish : manifest(['es'])),
  }));
  const runtime = jest.requireActual<typeof import('@/lib/i18n/runtime')>('@/lib/i18n/runtime');
  expect(await runtime.ensureLocaleResources('es')).toBe(true);
  expect(fetchMock).toHaveBeenCalledWith(
    'https://locales.attndio.test/storage/v1/object/public/locales/es.v1.json',
  );
  expect(jest.requireMock('@/i18n').default.addResourceBundle).toHaveBeenCalledWith(
    'es',
    'translation',
    spanish,
    true,
    true,
  );
});

it('does not load Spanish when it is absent from the published manifest', async () => {
  fetchMock.mockResolvedValue({ ok: true, json: async () => manifest([]) });
  const runtime = jest.requireActual<typeof import('@/lib/i18n/runtime')>('@/lib/i18n/runtime');
  expect(await runtime.ensureLocaleResources('es')).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(jest.requireMock('@/i18n').default.addResourceBundle).not.toHaveBeenCalled();
});

it('rebrands already cached locale resources without fetching or publishing a replacement', async () => {
  const spanish = { common: { appName: 'Arrivio' }, features: { title: 'Abrir Arrivio' } };
  values.set(manifestKey, JSON.stringify({ at: Date.now(), manifest: manifest(['es']) }));
  values.set('attndio.i18n.es', JSON.stringify({ version: 'v1', data: spanish }));
  const runtime = jest.requireActual<typeof import('@/lib/i18n/runtime')>('@/lib/i18n/runtime');
  expect(await runtime.ensureLocaleResources('es')).toBe(true);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(jest.requireMock('@/i18n').default.addResourceBundle).toHaveBeenCalledWith(
    'es',
    'translation',
    { common: { appName: 'attnd.io' }, features: { title: 'Abrir attnd.io' } },
    true,
    true,
  );
  expect(JSON.parse(values.get('attndio.i18n.es')!).data).toEqual(spanish);
});
