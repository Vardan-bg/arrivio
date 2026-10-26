import { createContext, useContext, useEffect, type PropsWithChildren } from 'react';
import { useAuth } from '@/contexts/auth';
import { supportChat } from '@/lib/support-chat';
import { createSupportSession } from '@/lib/support-session';
import { storage } from '@/lib/storage';
import { useTranslation } from 'react-i18next';

const session = createSupportSession(supportChat, storage);
const SupportContext = createContext<((locale: string) => Promise<void>) | null>(null);

export function SupportProvider({ children }: PropsWithChildren) {
  const { user, isLoading } = useAuth();
  const { i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const accountId = user?.id ?? null;
  useEffect(() => {
    if (isLoading) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const show = () => {
      if (cancelled) return;
      attempts++;
      void session.show(accountId, locale).catch(() => {
        if (!cancelled && attempts < 3) retry = setTimeout(show, attempts * 1000);
      });
    };
    show();
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
    };
  }, [accountId, isLoading, locale]);

  return (
    <SupportContext.Provider value={(locale) => session.open(accountId, locale)}>
      {children}
    </SupportContext.Provider>
  );
}

export function useSupport() {
  const open = useContext(SupportContext);
  if (!open) throw new Error('SupportProvider is required');
  return open;
}
