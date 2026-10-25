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
