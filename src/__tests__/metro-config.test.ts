import path from 'node:path';

jest.mock('expo/metro-config', () => ({
  getDefaultConfig: () => ({ resolver: { blockList: [/original-exclusion/] }, maxWorkers: 8 }),
}));
jest.mock('nativewind/metro', () => ({ withNativeWind: (config: unknown) => config }));
jest.mock('@expo/metro-config/file-store', () => ({
  FileStore: jest.fn().mockImplementation((options: { root: string }) => ({ options })),
}));

beforeEach(() => {
  process.env.EXPO_METRO_CACHE = 'file';
});
afterEach(() => {
  process.env.EXPO_METRO_CACHE = 'file';
  jest.resetModules();
});

it('excludes only this checkout scratch trees, preserves exclusions and limits workers', () => {
  const config = jest.requireActual('../../metro.config.js');
  const excluded = (file: string) =>
    config.resolver.blockList.some((pattern: RegExp) => pattern.test(file));
  expect(
    excluded(path.join(config.projectRoot, '.tmp', 'old-worktree', 'node_modules', 'file.js')),
  ).toBe(true);
  expect(excluded(path.join(config.projectRoot, 'src', 'app', 'index.tsx'))).toBe(false);
  expect(excluded(path.join(config.projectRoot, 'node_modules', 'react', 'index.js'))).toBe(false);
  expect(excluded('original-exclusion')).toBe(true);
  expect(config.maxWorkers).toBe(2);
  expect(config.cacheStores[0].options.root).toMatch(/attndio-metro-[a-f0-9]{12}$/);
});

it('uses an in-memory cache on OneDrive or when requested, avoiding the EMFILE file cache', async () => {
  process.env.EXPO_METRO_CACHE = 'memory';
  jest.resetModules();
  const config = jest.requireActual('../../metro.config.js');
  const store = config.cacheStores[0];

  expect(store.constructor.name).toBe('MemoryStore');
  await store.set(Buffer.from([1, 2]), { value: 1 });
  expect(await store.get(Buffer.from([1, 2]))).toEqual({ value: 1 });
  store.clear();
  expect(await store.get(Buffer.from([1, 2]))).toBeNull();
});
