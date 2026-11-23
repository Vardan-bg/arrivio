import { fireEvent, render } from '@testing-library/react-native';

import { HomeNavigation } from '@/components/home-navigation';
import { Colors } from '@/constants/theme';

jest.mock('@/hooks/use-theme', () => ({ useTheme: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      ({
        'home.browse': 'Browse',
        'places.title': 'My places',
        'nav.alerts': 'Alerts',
      })[key] ?? key,
  }),
}));

describe.each(['light', 'dark'] as const)('HomeNavigation (%s)', (scheme) => {
  beforeEach(() => {
    jest.requireMock('@/hooks/use-theme').useTheme.mockReturnValue(Colors[scheme]);
  });

  it('announces the selected section and switches in both directions', async () => {
    const onChange = jest.fn();
    const { getByRole, rerender } = await render(
      <HomeNavigation value="browse" onChange={onChange} />,
    );

    expect(getByRole('tab', { name: 'Browse', selected: true })).toBeVisible();
    await fireEvent.press(getByRole('tab', { name: 'My places', selected: false }));
    expect(onChange).toHaveBeenLastCalledWith('my');

    await rerender(<HomeNavigation value="my" onChange={onChange} />);

    expect(getByRole('tab', { name: 'My places', selected: true })).toBeVisible();
    expect(getByRole('tab', { name: 'Browse', selected: false })).toBeVisible();
    await fireEvent.press(getByRole('tab', { name: 'Browse' }));
    expect(onChange).toHaveBeenLastCalledWith('browse');
  });

  it('keeps the icon and label on one row', async () => {
    const { getByRole } = await render(<HomeNavigation value="browse" onChange={jest.fn()} />);

    expect(getByRole('tab', { name: 'Browse' })).toHaveStyle({
      flexDirection: 'row',
      flexWrap: 'nowrap',
    });
  });

  it('keeps the current section mounted when its tab is tapped again', async () => {
    const onChange = jest.fn();
    const { getByRole } = await render(<HomeNavigation value="my" onChange={onChange} />);

    await fireEvent.press(getByRole('tab', { name: 'My places' }));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('offers Alerts next to the home sections without marking it selected', async () => {
    const view = await render(<HomeNavigation value="browse" onChange={jest.fn()} locale="en" />);
    const routerMock = jest.requireMock('expo-router').router as { push: jest.Mock };

    expect(view.getByRole('tab', { name: 'Alerts', selected: false })).toBeVisible();
    await fireEvent.press(view.getByRole('tab', { name: 'Alerts' }));

    expect(routerMock.push).toHaveBeenCalledWith('/en/user/watches');
  });
});
