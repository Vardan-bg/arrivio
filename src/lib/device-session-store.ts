import { Platform } from 'react-native';
import { storage } from '@/lib/storage';
const key = 'attndio.paired-device';
// Web device credentials are tab-local; owner auth and other tabs are untouched.
// If browser persistence is blocked, the current in-memory session still works.
let memory: string | null = null;
export const deviceSessionStore = {
  async get(): Promise<string | null> {
    if (Platform.OS !== 'web') return storage.get(key);
    try {
      return typeof window !== 'undefined'
        ? (window.sessionStorage.getItem(key) ?? memory)
        : memory;
    } catch {
      return memory;
    }
  },
  async set(value: string | null) {
    memory = value;
    if (Platform.OS !== 'web') {
      if (value) await storage.set(key, value);
      else await storage.remove(key);
      return;
    }
    try {
      if (typeof window !== 'undefined') {
        if (value) window.sessionStorage.setItem(key, value);
        else window.sessionStorage.removeItem(key);
      }
    } catch {
      /* session remains in memory */
    }
  },
};
