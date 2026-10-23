import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Device key-value storage (AsyncStorage) that never rejects.
 *
 * Storage can throw — Safari private mode, blocked/third-party storage, a
 * quota error — and an unguarded `AsyncStorage.getItem()` in an effect then
 * surfaces as an unhandled rejection (console noise, and a red box in dev).
 * One seam keeps every call site safe by construction: a failed read degrades
 * to "no value", a failed write to a no-op. The first failure is logged once
 * so it is still diagnosable without spamming.
 */
let warned = false;
function warnOnce(op: string, err: unknown): void {
  if (warned) return;
  warned = true;
  console.warn(`[storage] ${op} failed; continuing without persistence`, err);
}

// Read old installed-app data once; all new writes use the current namespace.
function legacyKey(key: string): string | null {
  if (key === '@attndio/manual_location') return '@arrivio/manual_location';
  if (/^attndio\.(auth-token|uiLocale|i18n\..+)$/.test(key))
    return key.replace(/^attndio\./, 'arrivio.');
  return null;
}

// Serialize each key so an in-flight migration cannot restore a signed-out token
// or overwrite a newer value while its AsyncStorage operations are pending.
const pending = new Map<string, Promise<void>>();
function inOrder<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const result = (pending.get(key) ?? Promise.resolve()).then(operation);
  const settled = result.then(
    () => {},
    () => {},
  );
  pending.set(key, settled);
  void settled.then(() => {
    if (pending.get(key) === settled) pending.delete(key);
  });
  return result;
}

export const storage = {
  async get(key: string): Promise<string | null> {
    return inOrder(key, async () => {
      try {
        const current = await AsyncStorage.getItem(key);
        if (current !== null) return current;
        const previousKey = legacyKey(key);
        if (!previousKey) return null;
        const previous = await AsyncStorage.getItem(previousKey);
        if (previous === null) return null;
        try {
          await AsyncStorage.setItem(key, previous);
          await AsyncStorage.removeItem(previousKey);
        } catch (err) {
          // A failed migration must not discard an otherwise readable session.
          warnOnce('migrate', err);
        }
        return previous;
      } catch (err) {
        warnOnce('get', err);
        return null;
      }
    });
  },
  async set(key: string, value: string): Promise<void> {
    return inOrder(key, async () => {
      try {
        await AsyncStorage.setItem(key, value);
        const previousKey = legacyKey(key);
        if (previousKey) await AsyncStorage.removeItem(previousKey);
      } catch (err) {
        warnOnce('set', err);
      }
    });
  },
  async remove(key: string): Promise<void> {
    return inOrder(key, async () => {
      try {
        const previousKey = legacyKey(key);
        await Promise.all([
          AsyncStorage.removeItem(key),
          ...(previousKey ? [AsyncStorage.removeItem(previousKey)] : []),
        ]);
      } catch (err) {
        warnOnce('remove', err);
      }
    });
  },
};
