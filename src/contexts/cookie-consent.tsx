import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import { Platform } from 'react-native';
import { storage } from '@/lib/storage';
import { COOKIE_VERSION } from '@/lib/legal';

export const COOKIE_CONSENT_KEY = 'attndio.cookie-consent';
type Consent = 'necessary' | 'support';
const Context = createContext({
  supportAllowed: Platform.OS !== 'web',
  visible: false,
  choose: (_choice: Consent) => {},
  reopen: () => {},
});
export function CookieConsentProvider({ children }: PropsWithChildren) {
  const [choice, setChoice] = useState<Consent | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let active = true;
    void storage.get(COOKIE_CONSENT_KEY).then((saved) => {
      if (!active) return;
      const value =
        saved === `${COOKIE_VERSION}:support`
          ? 'support'
          : saved === `${COOKIE_VERSION}:necessary`
            ? 'necessary'
            : null;
      setChoice(value);
      setVisible(value === null);
    });
    return () => {
      active = false;
    };
  }, []);
  return (
    <Context.Provider
      value={{
        supportAllowed: Platform.OS !== 'web' || choice === 'support',
        visible,
        choose: (value) => {
          const revoke = choice === 'support' && value === 'necessary';
          setChoice(value);
          setVisible(false);
          void storage.set(COOKIE_CONSENT_KEY, `${COOKIE_VERSION}:${value}`).then(() => {
            // Unload the already running third-party SDK on withdrawal.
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
