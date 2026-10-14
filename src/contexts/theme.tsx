import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import { Platform, useColorScheme } from 'react-native';
import { storage } from '@/lib/storage';

import { THEME_STORAGE_KEY } from '@/constants/theme';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ThemeScheme = 'light' | 'dark';

type ThemeContextValue = {
  /** The user's stored choice. */
  preference: ThemePreference;
  /** The theme actually in effect (preference resolved against the OS). */
  scheme: ThemeScheme;
  setPreference: (preference: ThemePreference) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

/** Storage value → preference; anything unknown (or missing) is `system`. */
export function parseThemePreference(raw: string | null): ThemePreference {
  return raw === 'light' || raw === 'dark' ? raw : 'system';
}

/**
 * Theme ownership:
 *
 * - **Native** — React state drives literal `Colors[scheme]` values (no static
 *   export, no flash; the splash covers startup).
 * - **Web** — the colors come from CSS variables (`global.css`) and the
 *   `dark` class on `<html>`, applied *before paint* by the inline script in
 *   `+html.tsx` from the same `THEME_STORAGE_KEY`. React only mirrors that
 *   state: the first client render is forced to `light` so it matches the
 *   statically exported HTML, then the real preference is applied after mount.
 *   Since no color value depends on this state on web, the switch is invisible —
 *   no hydration mismatch and no flash.
 */
export function ThemeProvider({ children }: PropsWithChildren) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  // Native has no static export to match, so it is hydrated from the start.
  const [hydrated, setHydrated] = useState(Platform.OS !== 'web');

  useEffect(() => {
    let cancelled = false;
    storage.get(THEME_STORAGE_KEY).then((saved) => {
      if (!cancelled) setPreferenceState(parseThemePreference(saved));
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration flag, intentional
    setHydrated(true);
    return () => {
      cancelled = true;
    };
  }, []);

  const resolved: ThemeScheme =
    preference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;
  const scheme: ThemeScheme = hydrated ? resolved : 'light';

  // Keep the DOM class (and therefore every CSS variable) in sync with the
  // resolved theme: covers user changes and OS changes while on `system`.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', scheme === 'dark');
  }, [scheme]);

  function setPreference(next: ThemePreference) {
    setPreferenceState(next);
    void storage.set(THEME_STORAGE_KEY, next);
  }

  return (
    <ThemeContext.Provider value={{ preference, scheme, setPreference }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useThemeContext() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useThemeContext must be used within ThemeProvider');
  return ctx;
}
