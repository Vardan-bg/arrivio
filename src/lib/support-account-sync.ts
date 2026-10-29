import { apiFetch } from '@/lib/api-client';

type Adapter = {
  sessionId: () => string | null | Promise<string | null>;
  setToken: (token: string) => void;
  setLanguageToken?: (token: string) => void;
  visitorId?: () => Promise<string>;
};
type ChatIdentity = { token: string; email?: string | null };

/** Synchronize account chat identity and short-lived bot context, never app access tokens. */
export function createSupportAccountSync(adapter: Adapter) {
  let account: string | null | undefined;
  let revision = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let inFlight: Promise<void> | undefined;
  let locale = 'en';
  let identityRevision = 0;
  let identityRequest: Promise<ChatIdentity> | undefined;

  async function identity(): Promise<ChatIdentity | null> {
    if (!account) return null;
    const expectedRevision = identityRevision;
    const request = (identityRequest ??= apiFetch<ChatIdentity>('/api/support/crisp/identity', {
      method: 'POST',
    }));
    try {
      const result = await request;
      const { token } = result;
      if (identityRevision !== expectedRevision || typeof token !== 'string' || token.length < 20)
        throw Error('support_unavailable');
      return result;
    } catch {
      if (identityRequest === request) identityRequest = undefined;
      // Do not silently open a separate anonymous conversation for a signed-in user.
      throw Error('support_unavailable');
    }
  }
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
        const currentSession = await adapter.sessionId();
        if (revision === expectedRevision && currentSession === session) adapter.setToken(token);
      } catch {
        /* Offline or expired auth must not prevent opening support. Old tokens expire. */
      }
    };
    inFlight = run();
    try {
      await inFlight;
    } finally {
      inFlight = undefined;
      if (
        revision !== expectedRevision &&
        account !== undefined &&
        (account || adapter.setLanguageToken)
      )
        void refresh();
    }
  }
  return {
    stop() {
      revision++;
      identityRevision++;
      identityRequest = undefined;
      if (timer) clearInterval(timer);
      timer = undefined;
      account = undefined;
    },
    identity,
    refresh,
    start(accountId: string | null, appLocale = locale) {
      if (account === accountId && locale === appLocale) return;
      if (account !== accountId) {
        identityRevision++;
        identityRequest = undefined;
      }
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
      identityRevision++;
      identityRequest = undefined;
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
