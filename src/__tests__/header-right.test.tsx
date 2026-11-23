import { fireEvent, render } from '@testing-library/react-native';

import { HeaderRight } from '@/components/header-right';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  usePathname: () => '/en',
}));
jest.mock('@/lib/api/account', () => ({
  getAccountSubscription: jest.fn().mockResolvedValue({ features: {} }),
}));
jest.mock('@/contexts/auth', () => ({
  useAuth: () => ({
    availableRoles: ['user'],
    switchView: jest.fn(),
    signOut: jest.fn(),
    activeView: 'user',
    user: { id: 'u1', email: 'person@example.com' },
    profile: { is_queue_owner: true, is_admin: false },
    enableOwnerRole: jest.fn(),
  }),
}));
jest.mock('@/contexts/theme', () => ({
  useThemeContext: () => ({ preference: 'system', setPreference: jest.fn() }),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const routerMock = jest.requireMock('expo-router').router as { push: jest.Mock };

async function openMenu() {
  const view = await render(<HeaderRight />);
  await fireEvent.press(view.getByRole('button', { name: 'common.settings' }));
  return view;
}

beforeEach(() => {
  routerMock.push.mockClear();
});

it('opens the account hub from the signed-in identity row', async () => {
  const view = await openMenu();

  expect(view.getByTestId('settings-identity-label')).toHaveTextContent(
    'person@example.com',
  );
  await fireEvent.press(view.getByTestId('settings-identity'));

  expect(routerMock.push).toHaveBeenCalledWith('/en/account');
});

it('keeps Alerts in the menu as a direct destination', async () => {
  const view = await openMenu();

  await fireEvent.press(view.getByTestId('settings-alerts'));

  expect(routerMock.push).toHaveBeenCalledWith('/en/user/watches');
});
