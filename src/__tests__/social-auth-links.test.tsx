import { fireEvent, render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { SocialAuthButtons } from '@/components/social-auth-buttons';
import { buildStartUrl, startOAuth } from '@/lib/api/oauth';

jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/lib/api/oauth', () => ({
  getEnabledProviders: async () => ['google'],
  buildStartUrl: jest.fn(() => 'https://example.com/oauth/google/start?platform=web'),
  startOAuth: jest.fn(async () => ({ status: 'cancelled' })),
}));
const originalOS = Platform.OS;
afterEach(() => {
  Platform.OS = originalOS;
  jest.clearAllMocks();
});

it('renders the web OAuth destination with the displayed consent and redirect options', async () => {
  Platform.OS = 'web';
  const ui = await render(<SocialAuthButtons locale="es" redirect="/es/owner" acceptedTerms />);
  const link = await ui.findByRole('link', { name: 'auth.continueWithGoogle' });
  expect(buildStartUrl).toHaveBeenCalledWith('google', {
    locale: 'es',
    redirect: '/es/owner',
    acceptedTerms: true,
  });
  expect(link.props.href).toBe('https://example.com/oauth/google/start?platform=web');
  expect(link.props.hrefAttrs?.rel).toBe('nofollow');
  const event = { ctrlKey: true, preventDefault: jest.fn() };
  await fireEvent.press(link, event);
  expect(event.preventDefault).not.toHaveBeenCalled();
  expect(startOAuth).not.toHaveBeenCalled();
});

it('removes the web destination when consent or form state disables sign-in', async () => {
  Platform.OS = 'web';
  const ui = await render(<SocialAuthButtons disabled />);
  const link = await ui.findByRole('link', { name: 'auth.continueWithGoogle' });
  expect(link).toBeDisabled();
  expect(link.props.href).toBeUndefined();
});

it('keeps the native authentication session as an action', async () => {
  Platform.OS = 'ios';
  const ui = await render(<SocialAuthButtons locale="hy" />);
  await fireEvent.press(await ui.findByRole('button', { name: 'auth.continueWithGoogle' }));
  expect(startOAuth).toHaveBeenCalledWith('google', {
    locale: 'hy',
    redirect: undefined,
    acceptedTerms: false,
  });
  expect(buildStartUrl).not.toHaveBeenCalled();
});
