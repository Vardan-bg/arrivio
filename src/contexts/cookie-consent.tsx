import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import { Platform } from 'react-native';
import { storage } from '@/lib/storage';
import { COOKIE_VERSION } from '@/lib/legal';

export const COOKIE_CONSENT_KEY = 'attndio.cookie-consent';

/**
 * Optional storage purposes are granted granularly (analytics and support chat
 * are independent). `none` keeps only strictly necessary storage.
 */
export type CookieChoice = 'none' | 'analytics' | 'support' | 'all';

const PURPOSES: Record<CookieChoice, { support: boolean; analytics: boolean }> = {
  none: { support: false, analytics: false },
  analytics: { support: false, analytics: true },
  support: { support: true, analytics: false },
  all: { support: true, analytics: true },
};

function parseChoice(saved: string | null): CookieChoice | null {
  if (!saved) return null;
  const prefix = `${COOKIE_VERSION}:`;
  if (!saved.startsWith(prefix)) return null;
  const value = saved.slice(prefix.length);
  if (value === 'necessary') return 'none';
  return Object.prototype.hasOwnProperty.call(PURPOSES, value) ? (value as CookieChoice) : null;
}

const Context = createContext({
  supportAllowed: Platform.OS !== 'web',
  analyticsAllowed: false,
  choice: null as CookieChoice | null,
  visible: false,
  choose: (_choice: CookieChoice) => {},
  reopen: () => {},
});

export function CookieConsentProvider({ children }: PropsWithChildren) {
  const [choice, setChoice] = useState<CookieChoice | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let active = true;
    void storage.get(COOKIE_CONSENT_KEY).then((saved) => {
      if (!active) return;
      const value = parseChoice(saved);
      setChoice(value);
      setVisible(value === null);
    });
    return () => {
      active = false;
    };
  }, []);

  const purposes = choice ? PURPOSES[choice] : PURPOSES.none;
  const supportAllowed = Platform.OS !== 'web' || purposes.support;
  const analyticsAllowed = Platform.OS === 'web' && purposes.analytics;

  return (
    <Context.Provider
      value={{
        supportAllowed,
        analyticsAllowed,
        choice,
        visible,
        choose: (value) => {
          const next = PURPOSES[value];
          const revoke =
            Platform.OS === 'web' &&
            ((supportAllowed && !next.support) || (analyticsAllowed && !next.analytics));
          setChoice(value);
          setVisible(false);
          void storage.set(COOKIE_CONSENT_KEY, `${COOKIE_VERSION}:${value}`).then(() => {
            // Unload already running third-party SDKs on withdrawal.
            if (revoke && typeof window !== 'undefined') window.location.reload();
          });
        },
        reopen: () => setVisible(true),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export const useCookieConsent = () => useContext(Context);
