import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';
import * as sdk from 'crisp-sdk-react-native';
import { supportChat } from '@/lib/support-chat';
import { CRISP_WEBSITE_ID } from '@/lib/support-config';
import { apiFetch } from '@/lib/api-client';

jest.mock('expo-constants', () => ({ __esModule: true, default: { appOwnership: 'expo' } }));
jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn() }));
jest.mock('crisp-sdk-react-native', () => ({
  configure: jest.fn(),
  resetSession: jest.fn(),
  setTokenId: jest.fn(),
  setUserEmail: jest.fn(),
  show: jest.fn(),
  setSessionString: jest.fn(),
  getSessionIdentifier: jest.fn(async () => null),
}));
jest.mock('@/lib/api-client', () => ({ apiFetch: jest.fn() }));
beforeEach(() => jest.useFakeTimers({ doNotFake: ['setTimeout'] }));
afterEach(() => jest.useRealTimers());

it('shows a native bubble without the SDK and rejects Expo Go and builds missing Crisp safely', async () => {
  await supportChat.show('en');
  await expect(supportChat.open('en')).rejects.toThrow('support_build_required:expo-go');
  expect(sdk.configure).not.toHaveBeenCalled();
  Object.assign(Constants, { appOwnership: null });
  jest.mocked(requireOptionalNativeModule).mockReturnValue(null);
  await expect(supportChat.open('en')).rejects.toThrow('support_build_required:no-native-module');
  expect(requireOptionalNativeModule).toHaveBeenCalledWith('ExpoCrispSdk');
  expect(sdk.configure).not.toHaveBeenCalled();
  jest.mocked(requireOptionalNativeModule).mockReturnValue({} as never);
  supportChat.reset();
  await supportChat.open('en');
  expect(sdk.configure).toHaveBeenCalledWith(CRISP_WEBSITE_ID);
  expect(sdk.resetSession).toHaveBeenCalledTimes(1);
  expect(jest.mocked(sdk.resetSession).mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(sdk.show).mock.invocationCallOrder[0],
  );
  await supportChat.open('en');
  expect(sdk.configure).toHaveBeenCalledTimes(1);
  supportChat.reset();
  expect(sdk.resetSession).toHaveBeenCalledTimes(2);
});

it('restores account history before showing native chat and clears identity before resetting', async () => {
  jest.clearAllMocks();
  jest
    .mocked(apiFetch)
    .mockResolvedValue({ token: 'private-native-continuity-token', email: 'a@test.invalid' });
  supportChat.syncAccount('account-a');
  await supportChat.open('en');
  expect(sdk.setTokenId).toHaveBeenCalledWith('private-native-continuity-token');
  expect(sdk.setUserEmail).toHaveBeenCalledWith('a@test.invalid');
  expect(jest.mocked(sdk.setUserEmail).mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(sdk.show).mock.invocationCallOrder[0],
  );
  expect(jest.mocked(sdk.setTokenId).mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(sdk.resetSession).mock.invocationCallOrder[0],
  );
  expect(jest.mocked(sdk.resetSession).mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(sdk.show).mock.invocationCallOrder[0],
  );
  supportChat.syncAccount(null);
  supportChat.reset();
  expect(sdk.setTokenId).toHaveBeenLastCalledWith(null);
  expect(jest.mocked(sdk.setTokenId).mock.invocationCallOrder.at(-1)).toBeLessThan(
    jest.mocked(sdk.resetSession).mock.invocationCallOrder.at(-1)!,
  );
});
