import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';
import * as sdk from 'crisp-sdk-react-native';
import { supportChat } from '@/lib/support-chat';
import { CRISP_WEBSITE_ID } from '@/lib/support-config';

jest.mock('expo-constants', () => ({ __esModule: true, default: { appOwnership: 'expo' } }));
jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn() }));
jest.mock('crisp-sdk-react-native', () => ({
  configure: jest.fn(),
  resetSession: jest.fn(),
  show: jest.fn(),
  setSessionString: jest.fn(),
  getSessionIdentifier: jest.fn(async () => null),
}));
jest.mock('@/lib/api-client', () => ({ apiFetch: jest.fn() }));

it('shows a native bubble without the SDK and rejects Expo Go and builds missing Crisp safely', async () => {
  await supportChat.show('en');
  await expect(supportChat.open('en')).rejects.toThrow('support_build_required');
  expect(sdk.configure).not.toHaveBeenCalled();
  Object.assign(Constants, { appOwnership: null });
  jest.mocked(requireOptionalNativeModule).mockReturnValue(null);
  await expect(supportChat.open('en')).rejects.toThrow('support_build_required');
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
