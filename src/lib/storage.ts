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

export const storage = {
  async get(key: string): Promise<string | null> {
    try {
      return await AsyncStorage.getItem(key);
    } catch (err) {
      warnOnce('get', err);
      return null;
    }
  },
  async set(key: string, value: string): Promise<void> {
    try {
      await AsyncStorage.setItem(key, value);
    } catch (err) {
      warnOnce('set', err);
    }
  },
  async remove(key: string): Promise<void> {
    try {
      await AsyncStorage.removeItem(key);
    } catch (err) {
      warnOnce('remove', err);
    }
  },
};
