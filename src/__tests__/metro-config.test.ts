import path from 'node:path';

jest.mock('expo/metro-config', () => ({
  getDefaultConfig: () => ({ resolver: { blockList: [/original-exclusion/] }, maxWorkers: 8 }),
}));
jest.mock('nativewind/metro', () => ({ withNativeWind: (config: unknown) => config }));
jest.mock('@expo/metro-config/file-store', () => ({
  FileStore: jest.fn().mockImplementation((options: { root: string }) => ({ options })),
}));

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
