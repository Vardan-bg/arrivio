type ChatAdapter = {
  open: (locale: string) => Promise<void>;
  show: (locale: string) => Promise<void>;
  reset: () => void;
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
  const key = 'support.account';

  async function updateAccount(accountId: string | null) {
    const account = accountId ?? 'anonymous';
    const previous = currentAccount ?? (await store.get(key));
    if (previous !== account) adapter.reset();
    adapter.syncAccount?.(accountId);
    currentAccount = account;
    await store.set(key, account);
  }

  function enqueue(operation: () => Promise<void>) {
    const next = pending.then(operation);
    pending = next.catch(() => {});
    return next;
  }

  return {
    show(accountId: string | null, locale: string) {
      return enqueue(async () => {
        await updateAccount(accountId);
        await adapter.show(locale);
      });
    },
    syncAccount(accountId: string | null) {
      return enqueue(() => updateAccount(accountId));
    },
    open(accountId: string | null, locale: string) {
      return enqueue(async () => {
        await updateAccount(accountId);
        await adapter.open(locale);
      });
    },
  };
}
