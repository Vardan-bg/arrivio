import { supportChat } from '@/lib/support-chat';
jest.mock('@/lib/api-client', () => ({ apiFetch: jest.fn() }));

jest.mock('expo-constants', () => ({ __esModule: true, default: { appOwnership: null } }));
jest.mock('expo', () => ({ requireOptionalNativeModule: () => null }));
jest.mock('crisp-sdk-react-native', () => {
  throw new Error('The throwing SDK loader must never run in an old native build');
});

it('never imports the throwing SDK when an installed development build lacks Crisp', async () => {
  await expect(supportChat.show('en')).resolves.toBeUndefined();
  await expect(supportChat.open('en')).rejects.toThrow(
    'support_build_required:no-native-module',
  );
});
