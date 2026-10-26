import { createSupportSession } from '@/lib/support-session';

function setup(previous: string | null = null) {
  const events: string[] = [];
  const adapter = {
    show: jest.fn(async (locale: string) => {
      events.push(`show:${locale}`);
    }),
    open: jest.fn(async (locale: string) => {
      events.push(`open:${locale}`);
    }),
    reset: jest.fn(() => {
      events.push('reset');
    }),
    syncAccount: jest.fn(),
  };
  const store = { get: jest.fn(async () => previous), set: jest.fn(async () => {}) };
  return { session: createSupportSession(adapter, store), adapter, store, events };
}

it('resets a previous account before making the persistent bubble available', async () => {
  const { session, events, adapter } = setup('user-a');
  await session.show('user-b', 'en');
  expect(events).toEqual(['reset', 'show:en']);
  expect(adapter.open).not.toHaveBeenCalled();
});

it('preserves an existing conversation only for the same account on this device', async () => {
  const { session, adapter } = setup('user-a');
  await session.open('user-a', 'en');
  await session.open('user-a', 'es');
  expect(adapter.reset).not.toHaveBeenCalled();
  expect(adapter.syncAccount).toHaveBeenLastCalledWith('user-a');
  expect(adapter.open.mock.calls).toEqual([['en'], ['es']]);
});

it('clears persisted chat before a different account opens it', async () => {
  const { session, events, store } = setup('user-a');
  await session.open('user-b', 'en');
  expect(events).toEqual(['reset', 'open:en']);
  expect(store.set).toHaveBeenCalledWith('support.account', 'user-b');
});

it('clears chat on logout even without opening support again', async () => {
  const { session, events } = setup('user-a');
  await session.syncAccount(null);
  expect(events).toEqual(['reset']);
});

it('skips a queued open when logout has already been requested', async () => {
  const { session, events, store } = setup('user-a');
  await Promise.all([session.open('user-a', 'en'), session.syncAccount(null)]);
  expect(events).toEqual(['reset']);
  expect(store.set).toHaveBeenLastCalledWith('support.account', 'anonymous');
});

it('resets immediately on sign-out while an account history request is still loading', async () => {
  const { session, adapter } = setup('user-a');
  let release!: () => void;
  let started!: () => void;
  const loading = new Promise<void>((resolve) => {
    started = resolve;
  });
  adapter.open.mockImplementationOnce(async () => {
    started();
    await new Promise<void>((resolve) => {
      release = resolve;
    });
  });
  const opening = session.open('user-a', 'en');
  await loading;
  const logout = session.syncAccount(null);
  expect(adapter.reset).toHaveBeenCalledTimes(1);
  release();
  await Promise.all([opening, logout]);
  expect(adapter.syncAccount).toHaveBeenLastCalledWith(null);
});

it('can retry after an SDK failure', async () => {
  const { session, adapter } = setup();
  adapter.open.mockRejectedValueOnce(new Error('offline'));
  await expect(session.open(null, 'en')).rejects.toThrow('offline');
  await expect(session.open(null, 'en')).resolves.toBeUndefined();
});
