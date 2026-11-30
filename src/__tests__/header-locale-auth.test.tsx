import { render } from '@testing-library/react-native';

import { HeaderLocaleAuth } from '@/components/header-locale-auth';

let mockUser: { id: string } | null = null;

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({
  useAuth: () => ({ user: mockUser }),
}));
jest.mock('@/contexts/theme', () => ({
  useThemeContext: () => ({ scheme: 'light', setPreference: jest.fn() }),
}));
jest.mock('@/components/locale-menu', () => ({ LocaleMenu: () => null }));
jest.mock('@/components/header-right', () => ({ HeaderRight: () => null }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  usePathname: () => '/hi',
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => `translated:${key}` }),
}));

beforeEach(() => {
  mockUser = null;
});

it('renders the sign-in action through the active UI translation', async () => {
  const view = await render(<HeaderLocaleAuth />);
  expect(view.getByText('translated:auth.signIn')).toBeTruthy();
});

it('offers the theme toggle to guests but not to signed-in users', async () => {
  const guest = await render(<HeaderLocaleAuth />);
  expect(guest.getByTestId('header-theme-toggle')).toBeTruthy();

  guest.unmount();
  mockUser = { id: 'u1' };
  const signedIn = await render(<HeaderLocaleAuth />);
  expect(signedIn.queryByTestId('header-theme-toggle')).toBeNull();
});
