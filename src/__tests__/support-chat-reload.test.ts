import { CRISP_WEBSITE_ID } from '@/lib/support-config';

const mockConstants: { appOwnership: string | null; sessionId: string } = {
  appOwnership: null,
  sessionId: 'process-1',
};

jest.mock('expo-constants', () => ({ __esModule: true, default: mockConstants }));
jest.mock('expo', () => ({ requireOptionalNativeModule: () => ({}) }));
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

type ChatAdapter = { open: (locale: string) => Promise<void> };
type Sdk = { configure: jest.Mock; show: jest.Mock };

/** Android rejects the first native call after a reload on an unpatched build. */
const staleModuleError = new Error(
  "Call to function 'ExpoCrispSdk.configure' has been rejected. → Caused by: " +
    "java.lang.IllegalArgumentException: Cannot create an event emitter for module class " +
    "expo.modules.crispsdk.ExpoCrispSdkModule that isn't present in the module registry. " +
    'Available modules: [].',
);

function freshSupport() {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const chat = require('@/lib/support-chat').supportChat as ChatAdapter;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sdk = require('crisp-sdk-react-native') as Sdk;
  return { chat, sdk };
}

beforeEach(() => jest.clearAllMocks());

it('opens chat after a JS reload on a patched native build', async () => {
  const { chat, sdk } = freshSupport();
  await expect(chat.open('en')).resolves.toBeUndefined();
  expect(sdk.configure).toHaveBeenCalledWith(CRISP_WEBSITE_ID);
  expect(sdk.show).toHaveBeenCalledTimes(1);
});

it('asks for a restart when an unpatched build still holds stale bridges', async () => {
  const { chat, sdk } = freshSupport();
  sdk.configure.mockImplementation(() => {
    throw staleModuleError;
  });
  await expect(chat.open('en')).rejects.toThrow('support_restart_required');
  expect(sdk.show).not.toHaveBeenCalled();
});

it('does not retry or mask unrelated configure failures', async () => {
  const { chat, sdk } = freshSupport();
  sdk.configure.mockImplementation(() => {
    throw new Error('crisp_misconfigured');
  });
  await expect(chat.open('en')).rejects.toThrow('crisp_misconfigured');
  expect(sdk.configure).toHaveBeenCalledTimes(1);
});
