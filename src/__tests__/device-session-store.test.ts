import { Platform } from 'react-native';
import { deviceSessionStore, devicePrintPreference } from '@/lib/device-session-store';
jest.mock('@/lib/storage', () => ({
  storage: { get: jest.fn(), set: jest.fn(), remove: jest.fn() },
}));
const local = new Map<string, string>();
const session = new Map<string, string>();
const store = (values: Map<string, string>) => ({
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => values.set(key, value),
  removeItem: (key: string) => values.delete(key),
});
beforeEach(() => {
  local.clear();
  session.clear();
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage: store(local), sessionStorage: store(session) },
  });
});
it('keeps normal tab auth, launcher purposes and owner credentials isolated', async () => {
  local.set('attndio.auth-token', 'owner');
  await deviceSessionStore.set('tab-token');
  await deviceSessionStore.set('terminal-token', 'q.terminal');
  await deviceSessionStore.set('display-token', 'q.display');
  expect(await deviceSessionStore.get()).toBe('tab-token');
  expect(await deviceSessionStore.get('q.terminal')).toBe('terminal-token');
  expect(await deviceSessionStore.get('q.display')).toBe('display-token');
  await deviceSessionStore.set(null, 'q.terminal');
  expect(await deviceSessionStore.get('q.terminal')).toBeNull();
  expect(await deviceSessionStore.get('q.display')).toBe('display-token');
  expect(local.get('attndio.auth-token')).toBe('owner');
});
it('retains print opt-in in its own device context and can opt out', () => {
  expect(devicePrintPreference.get('q.terminal')).toBe(false);
  devicePrintPreference.set(true, 'q.terminal');
  expect(devicePrintPreference.get('q.terminal')).toBe(true);
  expect(devicePrintPreference.get()).toBe(false);
  expect(devicePrintPreference.get('q.display')).toBe(false);
  devicePrintPreference.set(false, 'q.terminal');
  expect(devicePrintPreference.get('q.terminal')).toBe(false);
});

it('stores print opt-in in persistent browser storage even for ordinary tabs', () => {
 devicePrintPreference.set(true);
 expect(local.get('attndio.paired-device.printing.tab')).toBe('true');
 expect(session.has('attndio.paired-device.printing.tab')).toBe(false);
});
