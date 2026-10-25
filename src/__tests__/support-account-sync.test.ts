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
