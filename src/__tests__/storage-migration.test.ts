import AsyncStorage from '@react-native-async-storage/async-storage';
import { storage } from '@/lib/storage';

beforeEach(async () => {
  jest.restoreAllMocks();
  await AsyncStorage.clear();
});

it.each([
  ['attndio.auth-token', 'arrivio.auth-token'],
  ['attndio.uiLocale', 'arrivio.uiLocale'],
  ['@attndio/manual_location', '@arrivio/manual_location'],
  ['attndio.i18n.manifest', 'arrivio.i18n.manifest'],
  ['attndio.i18n.es', 'arrivio.i18n.es'],
])('migrates existing data into %s without losing it', async (key, previous) => {
  await AsyncStorage.setItem(previous, 'saved-value');
  expect(await storage.get(key)).toBe('saved-value');
  expect(await AsyncStorage.getItem(key)).toBe('saved-value');
  expect(await AsyncStorage.getItem(previous)).toBeNull();
});

it('prefers an existing current session over an older token', async () => {
  await AsyncStorage.setItem('attndio.auth-token', 'current');
  await AsyncStorage.setItem('arrivio.auth-token', 'older');
  expect(await storage.get('attndio.auth-token')).toBe('current');
});

it('sign-out removes both tokens so a legacy session cannot return', async () => {
  await AsyncStorage.setItem('attndio.auth-token', 'current');
  await AsyncStorage.setItem('arrivio.auth-token', 'older');
  await storage.remove('attndio.auth-token');
  expect(await storage.get('attndio.auth-token')).toBeNull();
});

it('a new session removes the obsolete token', async () => {
  await AsyncStorage.setItem('arrivio.auth-token', 'older');
  await storage.set('attndio.auth-token', 'new');
  expect(await AsyncStorage.getItem('arrivio.auth-token')).toBeNull();
  expect(await storage.get('attndio.auth-token')).toBe('new');
});

it('keeps a readable legacy session when migration cannot write', async () => {
  await AsyncStorage.setItem('arrivio.auth-token', 'saved');
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('Quota'));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  expect(await storage.get('attndio.auth-token')).toBe('saved');
  expect(await AsyncStorage.getItem('arrivio.auth-token')).toBe('saved');
});

it('does not resurrect a token when sign-out overlaps a pending legacy read', async () => {
  let startRead!: () => void;
  let finishRead!: () => void;
  const readingLegacy = new Promise<void>((resolve) => {
    startRead = resolve;
  });
  jest
    .spyOn(AsyncStorage, 'getItem')
    .mockResolvedValueOnce(null)
    .mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finishRead = () => resolve('old-session');
          startRead();
        }),
    );
  const reading = storage.get('attndio.auth-token');
  await readingLegacy;
  const signingOut = storage.remove('attndio.auth-token');
  finishRead();
  await Promise.all([reading, signingOut]);
  expect(await storage.get('attndio.auth-token')).toBeNull();
});
