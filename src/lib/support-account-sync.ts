import { apiFetch } from '@/lib/api-client';

type Adapter = {
  sessionId: () => string | null | Promise<string | null>;
  setToken: (token: string) => void;
  setLanguageToken?: (token: string) => void;
  visitorId?: () => Promise<string>;
};

/** Keep only a short-lived backend assertion in Crisp, never the app access token. */
export function createSupportAccountSync(adapter: Adapter) {
  let account: string | null | undefined;
  let revision = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let inFlight: Promise<void> | undefined;
  let locale = 'en';
  async function refresh() {
    if (!account && !adapter.setLanguageToken) return;
    if (inFlight) return inFlight;
    const expectedRevision = revision;
    const run = async () => {
      try {
        if (adapter.setLanguageToken && adapter.visitorId) {
          try {
            const visitor = await adapter.visitorId();
            if (revision !== expectedRevision) return;
            const language = await apiFetch<{ token: string }>('/api/support/crisp/language', {
              method: 'POST',
              body: { visitor, locale },
            });
            if (revision !== expectedRevision) return;
            adapter.setLanguageToken(language.token);
          } catch {
            /* Older/offline backends must not prevent account-role synchronization. */
          }
        }
        if (revision !== expectedRevision) return;
        if (!account) return;
        const session = await adapter.sessionId();
        if (!session || revision !== expectedRevision) return;
        const { token } = await apiFetch<{ token: string }>('/api/support/crisp/context', {
          method: 'POST',
          body: { session },
        });
        if (revision === expectedRevision && (await adapter.sessionId()) === session)
          adapter.setToken(token);
      } catch {
        /* Offline or expired auth must not prevent opening support. Old tokens expire. */
      }
    };
    inFlight = run();
    try {
      await inFlight;
    } finally {
      inFlight = undefined;
      if (revision !== expectedRevision && (account || adapter.setLanguageToken)) void refresh();
    }
  }
  return {
    refresh,
    start(accountId: string | null, appLocale = locale) {
      if (account === accountId && locale === appLocale) return;
      revision++;
      account = accountId;
      locale = appLocale;
      if (timer) clearInterval(timer);
      adapter.setToken('');
      adapter.setLanguageToken?.('');
      if (account || adapter.setLanguageToken) {
        timer = setInterval(() => void refresh(), 120_000);
        void refresh();
      }
    },
    reset() {
      revision++;
      adapter.setToken('');
      adapter.setLanguageToken?.('');
    },
    setLocale(appLocale: string) {
      if (locale !== appLocale) {
        locale = appLocale;
        revision++;
        void refresh();
      }
    },
  };
}
