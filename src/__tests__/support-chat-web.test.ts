/** @jest-environment jsdom */
import { Crisp } from 'crisp-sdk-web';
import { supportChat } from '@/lib/support-chat.web';
import { CRISP_WEBSITE_ID } from '@/lib/support-config';
import { apiFetch } from '@/lib/api-client';

jest.mock('crisp-sdk-web', () => ({
  Crisp: {
    configure: jest.fn(),
    load: jest.fn(),
    setTokenId: jest.fn(),
    user: { setEmail: jest.fn() },
    session: {
      reset: jest.fn(),
      onLoaded: jest.fn(),
      getIdentifier: jest.fn(() => null),
      setData: jest.fn(),
    },
    chat: { show: jest.fn(), open: jest.fn(), close: jest.fn(), hide: jest.fn() },
  },
}));
jest.mock('@/lib/api-client', () => ({ apiFetch: jest.fn() }));
let sessionLoaded: () => void;
const onLoaded = jest.mocked(Crisp.session.onLoaded);
onLoaded.mockImplementation((callback) => {
  sessionLoaded = callback as () => void;
});
beforeEach(() => jest.useFakeTimers({ doNotFake: ['setTimeout'] }));
afterEach(() => jest.useRealTimers());

it('shows the bubble without opening chat, then resets after injection and before opening', async () => {
  supportChat.reset();
  expect(Crisp.load).not.toHaveBeenCalled();
  await supportChat.show('es');
  expect(Crisp.chat.show).toHaveBeenCalledTimes(1);
  expect(Crisp.chat.open).not.toHaveBeenCalled();
  await supportChat.open('es');
  expect(Crisp.configure).toHaveBeenCalledWith(CRISP_WEBSITE_ID, { autoload: false, locale: 'es' });
  expect(jest.mocked(Crisp.load).mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(Crisp.session.reset).mock.invocationCallOrder[0],
  );
  expect(jest.mocked(Crisp.session.reset).mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(Crisp.chat.open).mock.invocationCallOrder[0],
  );
  await supportChat.open('es');
  expect(Crisp.configure).toHaveBeenCalledTimes(1);
  supportChat.reset();
  expect(Crisp.chat.close).toHaveBeenCalledTimes(1);
  expect(Crisp.chat.hide).not.toHaveBeenCalled();
  expect(Crisp.session.reset).toHaveBeenCalledTimes(2);
});

it('loads the signed-in account history using its backend token before opening Crisp', async () => {
  supportChat.reset();
  jest.clearAllMocks();
  jest
    .mocked(apiFetch)
    .mockResolvedValue({ token: 'private-account-continuity-token', email: 'a@test.invalid' });
  supportChat.syncAccount('account-a');
  await supportChat.open('en');
  expect(apiFetch).toHaveBeenCalledWith('/api/support/crisp/identity', { method: 'POST' });
  expect(Crisp.setTokenId).toHaveBeenCalledWith('private-account-continuity-token');
  expect(Crisp.user.setEmail).toHaveBeenCalledWith('a@test.invalid');
  expect(jest.mocked(Crisp.user.setEmail).mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(Crisp.chat.open).mock.invocationCallOrder[0],
  );
  expect(jest.mocked(Crisp.setTokenId).mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(Crisp.load).mock.invocationCallOrder[0],
  );
  supportChat.syncAccount(null);
  supportChat.reset();
  expect(Crisp.setTokenId).toHaveBeenLastCalledWith();
  expect(jest.mocked(Crisp.setTokenId).mock.invocationCallOrder.at(-1)).toBeLessThan(
    jest.mocked(Crisp.session.reset).mock.invocationCallOrder.at(-1)!,
  );
});

it('switches the history token and supplied email when another account signs in', async () => {
  jest.clearAllMocks();
  jest
    .mocked(apiFetch)
    .mockResolvedValue({ token: 'private-account-a-continuity-token', email: 'a@test.invalid' });
  supportChat.syncAccount('account-a');
  await supportChat.open('en');
  expect(Crisp.setTokenId).toHaveBeenLastCalledWith('private-account-a-continuity-token');
  supportChat.reset();
  jest
    .mocked(apiFetch)
    .mockResolvedValue({ token: 'private-account-b-continuity-token', email: 'b@test.invalid' });
  supportChat.syncAccount('account-b');
  await supportChat.open('en');
  expect(Crisp.setTokenId).toHaveBeenLastCalledWith('private-account-b-continuity-token');
  expect(Crisp.user.setEmail).toHaveBeenLastCalledWith('b@test.invalid');
  jest.mocked(Crisp.user.setEmail).mockClear();
  sessionLoaded();
  expect(Crisp.user.setEmail).toHaveBeenCalledWith('b@test.invalid');
  expect(Crisp.user.setEmail).not.toHaveBeenCalledWith('a@test.invalid');
  expect(Crisp.session.reset).toHaveBeenCalled();
  supportChat.syncAccount(null);
  supportChat.reset();
});

it('does not open another anonymous chat if account history cannot be loaded', async () => {
  jest.clearAllMocks();
  jest.mocked(apiFetch).mockRejectedValue(Error('offline'));
  supportChat.syncAccount('account-offline');
  await expect(supportChat.open('en')).rejects.toThrow('support_unavailable');
  expect(Crisp.chat.open).not.toHaveBeenCalled();
  expect(Crisp.load).not.toHaveBeenCalled();
  supportChat.syncAccount(null);
  supportChat.reset();
});

it('closes and hides loaded chat when entering an operational screen', () => {
  jest.clearAllMocks();
  supportChat.hide();
  expect(Crisp.chat.close).toHaveBeenCalledTimes(1);
  expect(Crisp.chat.hide).toHaveBeenCalledTimes(1);
});

it('does not reappear if identity resolves after the route hides support', async () => {
  let resolve!: (value: { token: string }) => void;
  jest.mocked(apiFetch).mockImplementation((path) =>
    path.endsWith('/identity')
      ? new Promise((done) => {
          resolve = done;
        })
      : Promise.resolve({ token: 'context' }),
  );
  supportChat.syncAccount('late-account');
  const pending = supportChat.show('en');
  supportChat.hide();
  jest.clearAllMocks();
  resolve({ token: 'private-account-continuity-token' });
  await expect(pending).rejects.toThrow('support_unavailable');
  expect(Crisp.chat.show).not.toHaveBeenCalled();
  expect(Crisp.load).not.toHaveBeenCalled();
});

it('reapplies the signed-in email when Crisp finishes loading a restored session', async () => {
  supportChat.reset();
  jest
    .mocked(apiFetch)
    .mockResolvedValue({
      token: 'private-restored-account-token',
      email: 'customer-alice@seed.arrivio.test',
    });
  supportChat.syncAccount('restored-account');
  await supportChat.show('en');
  const loaded = sessionLoaded;
  // Loading/resetting a remote conversation can replace the eager user metadata.
  jest.mocked(Crisp.user.setEmail).mockClear();
  loaded();
  expect(Crisp.user.setEmail).toHaveBeenCalledWith('customer-alice@seed.arrivio.test');
  supportChat.syncAccount(null);
  supportChat.reset();
});

it('does not reapply a signed-in email after logout or while support is hidden', async () => {
  jest
    .mocked(apiFetch)
    .mockResolvedValue({ token: 'private-previous-account-token', email: 'previous@test.invalid' });
  supportChat.syncAccount('previous-account');
  await supportChat.show('en');
  supportChat.hide();
  jest.mocked(Crisp.user.setEmail).mockClear();
  sessionLoaded();
  expect(Crisp.user.setEmail).not.toHaveBeenCalled();
  supportChat.reset();
  supportChat.syncAccount(null);
  await supportChat.show('en');
  sessionLoaded();
  expect(Crisp.user.setEmail).not.toHaveBeenCalled();
  supportChat.reset();
});
