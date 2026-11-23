import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Button, Text } from 'react-native';

import { AppAnalyticsProvider, useAppAnalytics } from '@/contexts/app-analytics';
import { logNativeScreen, setNativeAnalyticsEnabled } from '@/lib/firebase-analytics';
import { storage } from '@/lib/storage';

const mockPath = { current: '/en' };

jest.mock('expo-router', () => ({ usePathname: () => mockPath.current }));
jest.mock('@/lib/i18n/current', () => ({ getCurrentLocale: () => 'en' }));
jest.mock('@/lib/firebase-analytics', () => ({
  setNativeAnalyticsEnabled: jest.fn(),
  logNativeScreen: jest.fn(),
  logNativeEvent: jest.fn(),
}));
jest.mock('@/lib/storage', () => ({
  storage: {
    get: jest.fn(async () => null),
    set: jest.fn(async () => {}),
    remove: jest.fn(async () => {}),
  },
}));

function Probe() {
  const { ready, choice, enabled, choose } = useAppAnalytics();
  return (
    <>
      <Text testID="probe">{`${ready}|${choice ?? 'null'}|${enabled}`}</Text>
      <Button title="grant" onPress={() => choose('granted')} />
      <Button title="deny" onPress={() => choose('denied')} />
    </>
  );
}

const ui = () =>
  render(
    <AppAnalyticsProvider>
      <Probe />
    </AppAnalyticsProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockPath.current = '/en';
  (storage.get as jest.Mock).mockResolvedValue(null);
});

it('starts disabled and waits for the first-run choice', async () => {
  const screen = await ui();
  await waitFor(() => expect(screen.getByTestId('probe').props.children).toBe('true|null|false'));
  expect(setNativeAnalyticsEnabled).toHaveBeenCalledWith(false);
  expect(logNativeScreen).not.toHaveBeenCalled();
});

it('persists a grant and reports screens without entity ids', async () => {
  const screen = await ui();
  await waitFor(() => expect(screen.getByTestId('probe').props.children).toBe('true|null|false'));

  fireEvent.press(screen.getByText('grant'));
  await waitFor(() =>
    expect(screen.getByTestId('probe').props.children).toBe('true|granted|true'),
  );
  expect(storage.set).toHaveBeenCalledWith('attndio.app-analytics-consent', 'granted');
  expect(setNativeAnalyticsEnabled).toHaveBeenCalledWith(true);

  mockPath.current = '/en/queues/550e8400-e29b-41d4-a716-446655440000';
  screen.rerender(
    <AppAnalyticsProvider>
      <Probe />
    </AppAnalyticsProvider>,
  );
  await waitFor(() => expect(logNativeScreen).toHaveBeenCalledWith('queues/:id'));

  fireEvent.press(screen.getByText('deny'));
  await waitFor(() => expect(setNativeAnalyticsEnabled).toHaveBeenLastCalledWith(false));
});

it('hydrates a stored grant and logs the current screen', async () => {
  (storage.get as jest.Mock).mockResolvedValue('granted');
  const screen = await ui();
  await waitFor(() =>
    expect(screen.getByTestId('probe').props.children).toBe('true|granted|true'),
  );
  await waitFor(() => expect(logNativeScreen).toHaveBeenCalledWith('home'));
  expect(setNativeAnalyticsEnabled).toHaveBeenCalledWith(true);
});
