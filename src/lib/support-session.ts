type ChatAdapter = {
  open: (locale: string) => Promise<void>;
  show: (locale: string) => Promise<void>;
  reset: () => void;
  hide?: () => void;
  syncAccount?: (accountId: string | null) => void;
};
type Store = {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
};

/** Serialize account changes and opens so a previous account's chat cannot flash. */
export function createSupportSession(adapter: ChatAdapter, store: Store) {
  let pending = Promise.resolve();
  let currentAccount: string | undefined;
  let requestedAccount: string | null | undefined;
  let revision = 0;
  let resetRevision = -1;
  const key = 'support.account';

  function clearChat(expectedRevision: number) {
    if (resetRevision === expectedRevision) return;
    adapter.reset();
    resetRevision = expectedRevision;
  }

  async function updateAccount(accountId: string | null, expectedRevision: number) {
    const account = accountId ?? 'anonymous';
    const previous = currentAccount ?? (await store.get(key));
    if (expectedRevision !== revision) return false;
    if (previous !== account) clearChat(expectedRevision);
    adapter.syncAccount?.(accountId);
    currentAccount = account;
    await store.set(key, account);
    return expectedRevision === revision;
  }

  function enqueue(accountId: string | null, operation: () => Promise<void>) {
    if (requestedAccount !== accountId) {
      const changed = requestedAccount !== undefined;
      requestedAccount = accountId;
      revision++;
      // Invalidate an in-flight identity request immediately, before waiting
      // for the old account's network request or queued open to finish.
      if (changed) clearChat(revision);
    }
    const expectedRevision = revision;
    const next = pending.then(async () => {
      if (expectedRevision !== revision) return;
      if (await updateAccount(accountId, expectedRevision)) await operation();
    });
    pending = next.catch(() => {});
    return next;
  }

  return {
    hide() {
      revision++;
      adapter.hide?.();
    },
    show(accountId: string | null, locale: string) {
      return enqueue(accountId, () => adapter.show(locale));
    },
    syncAccount(accountId: string | null) {
      return enqueue(accountId, async () => {});
    },
    open(accountId: string | null, locale: string) {
      return enqueue(accountId, () => adapter.open(locale));
    },
  };
}
