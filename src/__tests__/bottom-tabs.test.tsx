import { fireEvent, render } from '@testing-library/react-native';

import { BottomTabs } from '@/components/bottom-tabs';
import { Colors } from '@/constants/theme';
import { OWNER_TABS, USER_TABS } from '@/lib/app-tabs';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn() },
  usePathname: jest.fn(() => '/en'),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 24, left: 0, right: 0 }),
}));

jest.mock('@/hooks/use-theme', () => ({ useTheme: jest.fn() }));

jest.mock('@/hooks/use-tab-badges', () => ({
  useTabBadges: jest.fn(() => ({ places: false, alerts: false })),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      ({
        'nav.explore': 'Explore',
        'nav.alerts': 'Alerts',
        'nav.account': 'Account',
        'nav.overview': 'Overview',
        'nav.queues': 'Queues',
        'nav.more': 'More',
        'places.title': 'My places',
        'org.analytics': 'Analytics',
      })[key] ?? key,
  }),
}));

function mockRouter() {
  return jest.requireMock('expo-router').router as { replace: jest.Mock };
}

function setPathname(pathname: string) {
  jest.requireMock('expo-router').usePathname.mockReturnValue(pathname);
}

describe('BottomTabs', () => {
  beforeEach(() => {
    mockRouter().replace.mockClear();
    setPathname('/en');
    jest.requireMock('@/hooks/use-theme').useTheme.mockReturnValue(Colors.light);
    jest
      .requireMock('@/hooks/use-tab-badges')
      .useTabBadges.mockReturnValue({ places: false, alerts: false });
  });

  it('renders the user set with the current route selected', async () => {
    const { getByRole, getByTestId, getByText } = await render(
      <BottomTabs tabs={USER_TABS} testID="user-tabs" />,
    );

    expect(getByTestId('user-tabs-explore')).toBeVisible();
    expect(getByRole('tab', { name: 'Explore', selected: true })).toBeVisible();
    expect(getByRole('tab', { name: 'My places', selected: false })).toBeVisible();
    expect(getByRole('tab', { name: 'Alerts', selected: false })).toBeVisible();
    expect(getByRole('tab', { name: 'Account', selected: false })).toBeVisible();
    expect(getByText('My places')).toHaveStyle({ textAlign: 'center', width: '100%' });
  });

  it('navigates to another tab without pushing duplicate history', async () => {
    const { getByRole } = await render(<BottomTabs tabs={USER_TABS} testID="user-tabs" />);

    await fireEvent.press(getByRole('tab', { name: 'My places' }));

    expect(mockRouter().replace).toHaveBeenCalledWith('/en/my');
  });

  it('does not navigate when the selected tab is tapped again at its root', async () => {
    const { getByRole } = await render(<BottomTabs tabs={USER_TABS} testID="user-tabs" />);

    const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    await fireEvent.press(getByRole('tab', { name: 'Explore' }), event);

    expect(mockRouter().replace).not.toHaveBeenCalled();
  });

  it('navigates a highlighted tab to its root from a descendant screen', async () => {
    setPathname('/en/account/security');
    const { getByRole } = await render(<BottomTabs tabs={USER_TABS} testID="user-tabs" />);

    await fireEvent.press(getByRole('tab', { name: 'Account' }));

    expect(mockRouter().replace).toHaveBeenCalledWith('/en/account');
  });

  it('renders the owner set and marks the active queue tab', async () => {
    setPathname('/en/owner/queues');
    const { getByRole } = await render(<BottomTabs tabs={OWNER_TABS} testID="owner-tabs" />);

    expect(getByRole('tab', { name: 'Queues', selected: true })).toBeVisible();
    expect(getByRole('tab', { name: 'Overview', selected: false })).toBeVisible();
    expect(getByRole('tab', { name: 'Analytics', selected: false })).toBeVisible();
    expect(getByRole('tab', { name: 'More', selected: false })).toBeVisible();
  });

  it('keeps the nearest owner tab selected on a detail route', async () => {
    setPathname('/en/owner/webhooks');
    const { getByRole } = await render(<BottomTabs tabs={OWNER_TABS} testID="owner-tabs" />);

    expect(getByRole('tab', { name: 'Overview', selected: true })).toBeVisible();
    expect(getByRole('tab', { name: 'Queues', selected: false })).toBeVisible();
  });

  it('shows a dot on the tab that has a non-past update', async () => {
    jest
      .requireMock('@/hooks/use-tab-badges')
      .useTabBadges.mockReturnValue({ places: true, alerts: true });
    const { getByTestId } = await render(<BottomTabs tabs={USER_TABS} testID="user-tabs" />);

    expect(getByTestId('places-dot')).toBeVisible();
    expect(getByTestId('alerts-dot')).toBeVisible();
  });
});
