import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import CategoryScreen from '@/app/[locale]/browse/[category]';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ category: 'community', locale: 'en' }),
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'View' }));
const mockLocation = {
  location: { latitude: 40.18, longitude: 44.51, country: 'United States', countryCode: 'US' },
  regionConfirmed: false,
};
jest.mock('@/contexts/location', () => ({ useLocation: () => mockLocation }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/seo-head', () => ({ SeoHead: () => null, SeoData: () => null }));
jest.mock('@/lib/seo/generator', () => ({ generateSeo: () => ({}) }));
jest.mock('@/lib/seo/available-locales', () => ({ availableLocales: () => ['en'] }));
jest.mock('@/lib/public/discovery', () => ({ readInitialDiscovery: () => null }));
jest.mock('@/lib/i18n/href', () => ({ lhref: (path: string) => `/en${path}` }));
jest.mock('@/components/entity-cover', () => ({ EntityCover: () => null }));
jest.mock('@/components/public/public-nav', () => ({ PublicNav: () => null }));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/event-card', () => ({
  EventCard: ({ occurrence }: { occurrence: { queueName: string } }) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Text } = require('react-native');
    return <Text>{occurrence.queueName}</Text>;
  },
}));
jest.mock('@/lib/api/browse', () => ({ getOrgsByCategory: jest.fn() }));
jest.mock('@/lib/api/attendance', () => ({ getOccurrenceFeed: jest.fn() }));

const orgs = jest.requireMock('@/lib/api/browse').getOrgsByCategory as jest.Mock;
const feed = jest.requireMock('@/lib/api/attendance').getOccurrenceFeed as jest.Mock;
beforeEach(() => {
  jest.clearAllMocks();
  mockLocation.regionConfirmed = false;
  orgs.mockResolvedValue([{ id: 'org', name: 'Community center', queueCount: 12 }]);
  feed.mockImplementation(({ period }: { period: string }) =>
    Promise.resolve([
      { id: period, queueName: period === 'past' ? 'Last concert' : 'Next concert' },
    ]),
  );
});

it('does not sort category organizations by unconfirmed IP coordinates', async () => {
  const view = await render(<CategoryScreen />);
  await view.findByText('Community center');
  expect(orgs).toHaveBeenCalledWith('community', null, null, 'en', null);
});

it('reloads category organizations with coordinates and country after region confirmation', async () => {
  const view = await render(<CategoryScreen />);
  await view.findByText('Community center');
  expect(orgs).toHaveBeenLastCalledWith('community', null, null, 'en', null);
  mockLocation.regionConfirmed = true;
  await view.rerender(<CategoryScreen />);
  await waitFor(() =>
    expect(orgs).toHaveBeenLastCalledWith('community', 40.18, 44.51, 'en', 'US'),
  );
  expect(view.getByText('browse.categoryCountryHint')).toBeTruthy();
});

it('shows organizations without counts, then flat events with history opt-in', async () => {
  const ui = await render(<CategoryScreen />);
  await waitFor(() => expect(ui.getByText('Community center')).toBeTruthy());
  expect(ui.queryByText(/queueCount|12 queues/)).toBeNull();
  expect(ui.queryByText('Next concert')).toBeNull();
  await act(async () => {
    fireEvent.press(ui.getByText('home.events'));
  });
  expect(ui.getByText('Next concert')).toBeTruthy();
  expect(ui.queryByText('Community center')).toBeNull();
  await act(async () => {
    fireEvent.press(ui.getByText('browse.pastEvents'));
  });
  await waitFor(() => expect(ui.getByText('Last concert')).toBeTruthy());
  expect(feed).toHaveBeenLastCalledWith(
    expect.objectContaining({ period: 'past', category: 'community' }),
  );
  await act(async () => {
    fireEvent.press(ui.getByText('browse.upcoming'));
  });
  await waitFor(() => expect(ui.getByText('Next concert')).toBeTruthy());
});

it('keeps Events and history reachable when there are no upcoming events or organizations', async () => {
  orgs.mockResolvedValue([]);
  feed.mockResolvedValue([]);
  const ui = await render(<CategoryScreen />);
  await waitFor(() => expect(ui.getByText('browse.noOrgs')).toBeTruthy());
  await act(async () => {
    fireEvent.press(ui.getByText('home.events'));
  });
  expect(ui.getByText('browse.noEvents')).toBeTruthy();
  await act(async () => {
    fireEvent.press(ui.getByText('browse.pastEvents'));
  });
  await waitFor(() => expect(ui.getByText('browse.noPastEvents')).toBeTruthy());
});

it('loads older event pages without dropping the first page', async () => {
  feed
    .mockResolvedValueOnce(
      Array.from({ length: 30 }, (_, i) => ({ id: `${i}`, queueName: `Event ${i}` })),
    )
    .mockResolvedValueOnce([{ id: 'older', queueName: 'Older event' }]);
  const ui = await render(<CategoryScreen />);
  await waitFor(() => expect(ui.getByText('Community center')).toBeTruthy());
  await act(async () => {
    fireEvent.press(ui.getByText('home.events'));
  });
  await act(async () => {
    fireEvent.press(ui.getByText('browse.loadMore'));
  });
  await waitFor(() =>
    expect(feed).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 30 })),
  );
  expect(ui.getByText('Event 0')).toBeTruthy();
  expect(ui.queryByText('browse.loadMore')).toBeNull();
});

it('does not display upcoming events as history if the archive request fails', async () => {
  const ui = await render(<CategoryScreen />);
  await waitFor(() => expect(ui.getByText('Community center')).toBeTruthy());
  await act(async () => {
    fireEvent.press(ui.getByText('home.events'));
  });
  feed.mockRejectedValueOnce(new Error('offline'));
  await act(async () => {
    fireEvent.press(ui.getByText('browse.pastEvents'));
  });
  await waitFor(() => expect(ui.getByText('browse.loadError')).toBeTruthy());
  expect(ui.queryByText('Next concert')).toBeNull();
});
