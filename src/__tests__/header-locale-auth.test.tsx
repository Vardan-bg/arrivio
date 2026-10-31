import { render } from '@testing-library/react-native';

import { HeaderLocaleAuth } from '@/components/header-locale-auth';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({
  useAuth: () => ({ user: null }),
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

it('renders the sign-in action through the active UI translation', async () => {
  const view = await render(<HeaderLocaleAuth />);
  expect(view.getByText('translated:auth.signIn')).toBeTruthy();
});
