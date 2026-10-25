import { apiFetch } from '@/lib/api-client';

type Adapter = {
  sessionId: () => string | null | Promise<string | null>;
  setToken: (token: string) => void;
};

/** Keep only a short-lived backend assertion in Crisp, never the app access token. */
export function createSupportAccountSync(adapter: Adapter) {
  let account: string | null | undefined;
  let revision = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let inFlight: Promise<void> | undefined;
  async function refresh() {
    if (!account || inFlight) return;
    const expectedRevision = revision;
    const run = async () => {
      try {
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
      if (revision !== expectedRevision && account) void refresh();
    }
  }
  return {
    refresh,
    start(accountId: string | null) {
      if (account === accountId) return;
      revision++;
      account = accountId;
      if (timer) clearInterval(timer);
      adapter.setToken('');
      if (account) {
        timer = setInterval(() => void refresh(), 120_000);
        void refresh();
      }
    },
    reset() {
      revision++;
      adapter.setToken('');
    },
  };
}
