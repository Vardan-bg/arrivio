import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { usePathname } from 'expo-router';

import { analyticsScreenName } from '@/lib/analytics-screen';
import { logNativeScreen, setNativeAnalyticsEnabled } from '@/lib/firebase-analytics';
import { getCurrentLocale } from '@/lib/i18n/current';
import { storage } from '@/lib/storage';

export const APP_ANALYTICS_KEY = 'attndio.app-analytics-consent';

export type AppAnalyticsChoice = 'granted' | 'denied';

type Value = {
  choice: AppAnalyticsChoice | null;
  ready: boolean;
  enabled: boolean;
  choose: (choice: AppAnalyticsChoice) => void;
};

const Context = createContext<Value>({
  choice: null,
  ready: true,
  enabled: false,
  choose: () => {},
});

function parseChoice(saved: string | null): AppAnalyticsChoice | null {
  return saved === 'granted' || saved === 'denied' ? saved : null;
}

/**
 * Native (Android) analytics consent. Collection is disabled in `firebase.json`
 * and stays off until the visitor explicitly allows it. The choice is stored on
 * the device and can be changed again from Account → Security.
 */
export function AppAnalyticsProvider({ children }: PropsWithChildren) {
  const [choice, setChoice] = useState<AppAnalyticsChoice | null>(null);
  const [ready, setReady] = useState(false);
  const pathname = usePathname();
  const enabled = choice === 'granted';

  useEffect(() => {
    let active = true;
    void storage.get(APP_ANALYTICS_KEY).then((saved) => {
      if (!active) return;
      const value = parseChoice(saved);
      setChoice(value);
      setNativeAnalyticsEnabled(value === 'granted');
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!ready || !enabled) return;
    logNativeScreen(analyticsScreenName(pathname ?? '/', getCurrentLocale()));
  }, [ready, enabled, pathname]);

  const value = useMemo<Value>(
    () => ({
      choice,
      ready,
      enabled,
      choose: (next) => {
        setChoice(next);
        setNativeAnalyticsEnabled(next === 'granted');
        void storage.set(APP_ANALYTICS_KEY, next);
      },
    }),
    [choice, ready, enabled],
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useAppAnalytics = () => useContext(Context);
