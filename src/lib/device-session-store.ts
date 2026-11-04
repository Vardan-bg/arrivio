import { Platform } from 'react-native';
import { storage } from '@/lib/storage';
const key = 'attndio.paired-device';
// Web device credentials are tab-local; owner auth and other tabs are untouched.
// If browser persistence is blocked, the current in-memory session still works.
const memories = new Map<string, string>();
export const deviceSessionStore = {
  async get(profile?: string): Promise<string | null> {
    const memory = memories.get(profile ?? 'tab') ?? null;
    if (Platform.OS !== 'web') return storage.get(key);
    try {
      if (profile && typeof window !== 'undefined')
        return window.localStorage.getItem(`${key}.${profile}`);
      return typeof window !== 'undefined'
        ? (window.sessionStorage.getItem(key) ?? memory)
        : memory;
    } catch {
      return memory;
    }
  },
  async set(value: string | null, profile?: string) {
    if (value) memories.set(profile ?? 'tab', value);
    else memories.delete(profile ?? 'tab');
    if (Platform.OS !== 'web') {
      if (value) await storage.set(key, value);
      else await storage.remove(key);
      return;
    }
    try {
      if (typeof window !== 'undefined') {
        if (profile) {
          if (value) window.localStorage.setItem(`${key}.${profile}`, value);
          else window.localStorage.removeItem(`${key}.${profile}`);
          return;
        }
        if (value) window.sessionStorage.setItem(key, value);
        else window.sessionStorage.removeItem(key);
      }
    } catch {
      /* session remains in memory */
    }
  },
};

export const devicePrintPreference = {
  get(profile?: string) {
    try {
      return (
        typeof window !== 'undefined' &&
        (profile ? window.localStorage : window.sessionStorage).getItem(
          `${key}.printing.${profile ?? 'tab'}`,
        ) === 'true'
      );
    } catch {
      return false;
    }
  },
  set(enabled: boolean, profile?: string) {
    try {
      if (typeof window !== 'undefined')
        (profile ? window.localStorage : window.sessionStorage).setItem(
          `${key}.printing.${profile ?? 'tab'}`,
          String(enabled),
        );
    } catch {
      /* Current UI choice remains usable. */
    }
  },
};
