import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Button, Platform } from 'react-native';
import {
  CookieConsentProvider,
  COOKIE_CONSENT_KEY,
  useCookieConsent,
} from '@/contexts/cookie-consent';
import { CookieConfirmation } from '@/components/cookie-confirmation';
import { SupportProvider } from '@/contexts/support';
import { COOKIE_VERSION } from '@/lib/legal';
import { supportChat } from '@/lib/support-chat';

jest.mock('expo-router', () => ({ usePathname: () => '/en', Link: 'Link' }));
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ user: null, isLoading: false }) }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/lib/support-chat', () => ({
  supportChat: {
    show: jest.fn().mockResolvedValue(undefined),
    hide: jest.fn(),
    reset: jest.fn(),
    open: jest.fn().mockResolvedValue(undefined),
  },
}));
const originalOS = Platform.OS;
beforeEach(async () => {
  Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
  jest.clearAllMocks();
  await AsyncStorage.clear();
});
afterEach(async () => {
  await cleanup();
  Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
});
const App = () => (
  <CookieConsentProvider>
    <SupportProvider>
      <CookieConfirmation />
    </SupportProvider>
  </CookieConsentProvider>
);

it.each(['necessary', 'support'])(
  'persists %s and gates chat before and after remount',
  async (choice) => {
    const ui = await render(<App />);
    await waitFor(() => expect(ui.getByTestId('cookie-confirmation')).toBeTruthy());
    expect(supportChat.show).not.toHaveBeenCalled();
    await fireEvent.press(
      ui.getByText(choice === 'support' ? 'cookies.allowSupport' : 'cookies.necessary'),
    );
    await waitFor(() => expect(ui.queryByTestId('cookie-confirmation')).toBeNull());
    await waitFor(async () =>
      expect(await AsyncStorage.getItem(COOKIE_CONSENT_KEY)).toBe(`${COOKIE_VERSION}:${choice}`),
    );
    if (choice === 'support') await waitFor(() => expect(supportChat.show).toHaveBeenCalled());
    else expect(supportChat.show).not.toHaveBeenCalled();
    await ui.unmount();
    jest.clearAllMocks();
    const restored = await render(<App />);
    await waitFor(async () =>
      expect(await AsyncStorage.getItem(COOKIE_CONSENT_KEY)).toBe(`${COOKIE_VERSION}:${choice}`),
    );
    expect(restored.queryByTestId('cookie-confirmation')).toBeNull();
    if (choice === 'support') await waitFor(() => expect(supportChat.show).toHaveBeenCalled());
    else expect(supportChat.show).not.toHaveBeenCalled();
  },
);

it('asks again for an old policy version', async () => {
  await AsyncStorage.setItem(COOKIE_CONSENT_KEY, 'old:support');
  const ui = await render(<App />);
  await waitFor(() => expect(ui.getByTestId('cookie-confirmation')).toBeTruthy());
  expect(supportChat.show).not.toHaveBeenCalled();
});

it('does not prompt or block support on native', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
  const ui = await render(<App />);
  expect(ui.queryByTestId('cookie-confirmation')).toBeNull();
  await waitFor(() => expect(supportChat.show).toHaveBeenCalled());
});

it('reopens settings and withdraws permission, unloading the running chat', async () => {
  const reload = jest.fn();
  const priorWindow = global.window;
  Object.defineProperty(global, 'window', { value: { location: { reload } }, configurable: true });
  function Settings() {
    const { reopen } = useCookieConsent();
    return <Button title="Settings" onPress={reopen} />;
  }
  await AsyncStorage.setItem(COOKIE_CONSENT_KEY, `${COOKIE_VERSION}:support`);
  const ui = await render(
    <CookieConsentProvider>
      <SupportProvider>
        <Settings />
        <CookieConfirmation />
      </SupportProvider>
    </CookieConsentProvider>,
  );
  await waitFor(() => expect(supportChat.show).toHaveBeenCalled());
  await fireEvent.press(ui.getByText('Settings'));
  await fireEvent.press(ui.getByText('cookies.necessary'));
  await waitFor(() => expect(reload).toHaveBeenCalled());
  expect(supportChat.hide).toHaveBeenCalled();
  expect(await AsyncStorage.getItem(COOKIE_CONSENT_KEY)).toBe(`${COOKIE_VERSION}:necessary`);
  await ui.unmount();
  Object.defineProperty(global, 'window', { value: priorWindow, configurable: true });
});
