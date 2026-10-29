import { createSupportAccountSync } from '@/lib/support-account-sync';
import { apiFetch } from '@/lib/api-client';
jest.mock('@/lib/api-client', () => ({ apiFetch: jest.fn() }));
beforeEach(() => {
  // The shared afterEach drains work through a real setTimeout(0).
  jest.useFakeTimers({ doNotFake: ['setTimeout'] });
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());
function setup() {
  const adapter = { sessionId: jest.fn(() => 'session_test'), setToken: jest.fn() };
  return { adapter, sync: createSupportAccountSync(adapter) };
}
it('refreshes signed context for the current Crisp session and clears it on sign-out', async () => {
  jest.mocked(apiFetch).mockResolvedValue({ token: 'signed-context' });
  const { adapter, sync } = setup();
  sync.start('account-a');
  await jest.advanceTimersByTimeAsync(0);
  expect(apiFetch).toHaveBeenCalledWith('/api/support/crisp/context', {
    method: 'POST',
    body: { session: 'session_test' },
  });
  expect(adapter.setToken).toHaveBeenLastCalledWith('signed-context');
  await jest.advanceTimersByTimeAsync(120_000);
  expect(apiFetch).toHaveBeenCalledTimes(2);
  sync.start(null);
  expect(adapter.setToken).toHaveBeenLastCalledWith('');
  await jest.advanceTimersByTimeAsync(240_000);
  expect(apiFetch).toHaveBeenCalledTimes(2);
});
it('discards an old account response after sign-out', async () => {
  let resolve!: (value: { token: string }) => void;
  jest.mocked(apiFetch).mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { adapter, sync } = setup();
  sync.start('account-a');
  await jest.advanceTimersByTimeAsync(0);
  sync.start(null);
  resolve({ token: 'old-account' });
  await jest.advanceTimersByTimeAsync(0);
  expect(adapter.setToken).not.toHaveBeenCalledWith('old-account');
});
it('waits for the SDK session and rejects a response belonging to a reset conversation', async () => {
  jest.mocked(apiFetch).mockResolvedValue({ token: 'wrong-session' });
  const { adapter, sync } = setup();
  adapter.sessionId.mockReturnValueOnce(null as unknown as string);
  sync.start('account-a');
  await jest.advanceTimersByTimeAsync(0);
  expect(apiFetch).not.toHaveBeenCalled();
  adapter.sessionId.mockReturnValueOnce('session_old').mockReturnValue('session_new');
  await sync.refresh();
  expect(adapter.setToken).not.toHaveBeenCalledWith('wrong-session');
  sync.start(null);
});
it('discards role context if sign-out occurs during the final native session read', async () => {
  let finish!: (session: string | null) => void;
  jest.mocked(apiFetch).mockResolvedValue({ token: 'previous-account-roles' });
  const adapter = {
    sessionId: jest
      .fn<Promise<string | null> | string, []>()
      .mockReturnValueOnce('session_test')
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      ),
    setToken: jest.fn(),
  };
  const sync = createSupportAccountSync(adapter);
  sync.start('account-a');
  await jest.advanceTimersByTimeAsync(0);
  sync.start(null);
  finish('session_test');
  await jest.advanceTimersByTimeAsync(0);
  expect(adapter.setToken).not.toHaveBeenCalledWith('previous-account-roles');
});
it('provides anonymous identity and selected app locale before any Crisp conversation exists', async () => {
  jest.mocked(apiFetch).mockResolvedValue({ token: 'signed-language' });
  const adapter = {
    sessionId: jest.fn(() => null),
    setToken: jest.fn(),
    visitorId: jest.fn(async () => 'visitor_stable_browser_identity'),
    setLanguageToken: jest.fn(),
  };
  const sync = createSupportAccountSync(adapter);
  sync.start(null, 'hy');
  await jest.advanceTimersByTimeAsync(0);
  expect(apiFetch).toHaveBeenCalledWith('/api/support/crisp/language', {
    method: 'POST',
    body: { visitor: 'visitor_stable_browser_identity', locale: 'hy' },
  });
  expect(adapter.setLanguageToken).toHaveBeenLastCalledWith('signed-language');
  sync.setLocale('es');
  await jest.advanceTimersByTimeAsync(0);
  expect(apiFetch).toHaveBeenLastCalledWith('/api/support/crisp/language', {
    method: 'POST',
    body: { visitor: 'visitor_stable_browser_identity', locale: 'es' },
  });
  sync.reset();
});
it('does not apply a previous account language response after an account switch', async () => {
  let finish!: (value: { token: string }) => void;
  jest
    .mocked(apiFetch)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({ token: 'new-language' });
  const adapter = {
    sessionId: jest.fn(() => null),
    setToken: jest.fn(),
    visitorId: jest.fn(async () => 'visitor_stable_browser_identity'),
    setLanguageToken: jest.fn(),
  };
  const sync = createSupportAccountSync(adapter);
  sync.start('account-a', 'en');
  await jest.advanceTimersByTimeAsync(0);
  sync.start('account-b', 'es');
  finish({ token: 'old-language' });
  await jest.advanceTimersByTimeAsync(0);
  expect(adapter.setLanguageToken).not.toHaveBeenCalledWith('old-language');
  expect(adapter.setLanguageToken).toHaveBeenCalledWith('new-language');
  sync.reset();
});
it('keeps role context available if the backend has not yet gained the language endpoint', async () => {
  jest.mocked(apiFetch).mockImplementation(async (path) => {
    if (path.endsWith('/language')) throw Error('not found');
    return { token: 'roles-still-work' } as never;
  });
  const adapter = {
    sessionId: jest.fn(() => 'session_test'),
    setToken: jest.fn(),
    visitorId: jest.fn(async () => 'visitor_stable_browser_identity'),
    setLanguageToken: jest.fn(),
  };
  const sync = createSupportAccountSync(adapter);
  sync.start('account-a', 'en');
  await jest.advanceTimersByTimeAsync(0);
  expect(adapter.setToken).toHaveBeenCalledWith('roles-still-work');
  sync.reset();
});

it('reuses one account identity across opens and locale changes, and drops it on account switches', async () => {
  jest.mocked(apiFetch).mockImplementation(async (path) => {
    if (path.endsWith('/identity')) return { token: 'private-account-history-token' } as never;
    return { token: 'roles' } as never;
  });
  const { sync } = setup();
  sync.start('account-a');
  expect(await sync.identity()).toEqual({ token: 'private-account-history-token' });
  sync.setLocale('fr');
  expect(await sync.identity()).toEqual({ token: 'private-account-history-token' });
  expect(
    jest.mocked(apiFetch).mock.calls.filter(([path]) => path.endsWith('/identity')),
  ).toHaveLength(1);
  sync.start(null);
  expect(await sync.identity()).toBeNull();
  sync.start('account-b');
  expect(await sync.identity()).toEqual({ token: 'private-account-history-token' });
  expect(
    jest.mocked(apiFetch).mock.calls.filter(([path]) => path.endsWith('/identity')),
  ).toHaveLength(2);
  sync.start(null);
});

it('rejects a delayed identity from a previous account, then permits retry after a network failure', async () => {
  let finish!: (value: { token: string }) => void;
  jest.mocked(apiFetch).mockImplementation(async (path) => {
    if (!path.endsWith('/identity')) return { token: 'roles' } as never;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  const { sync } = setup();
  sync.start('account-a');
  const old = sync.identity();
  const rejected = expect(old).rejects.toThrow('support_unavailable');
  sync.start('account-b');
  finish({ token: 'previous-account-history-token' });
  await rejected;
  jest.mocked(apiFetch).mockRejectedValueOnce(Error('offline'));
  await expect(sync.identity()).rejects.toThrow('support_unavailable');
  jest.mocked(apiFetch).mockResolvedValue({ token: 'current-account-history-token' });
  expect(await sync.identity()).toEqual({ token: 'current-account-history-token' });
  sync.start(null);
});

it('stops background synchronization and resumes for the same account', async () => {
  jest.mocked(apiFetch).mockResolvedValue({ token: 'signed-context' });
  const { sync } = setup();
  sync.start('account-a');
  await jest.advanceTimersByTimeAsync(0);
  sync.stop();
  jest.mocked(apiFetch).mockClear();
  await jest.advanceTimersByTimeAsync(240_000);
  expect(apiFetch).not.toHaveBeenCalled();
  sync.start('account-a');
  await jest.advanceTimersByTimeAsync(0);
  expect(apiFetch).toHaveBeenCalled();
  sync.stop();
});
