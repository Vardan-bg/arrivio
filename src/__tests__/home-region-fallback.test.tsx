import { act, render, waitFor } from '@testing-library/react-native';

import Home from '@/app/[locale]/index';
import { getOccurrenceFeed } from '@/lib/api/attendance';
import { getDiscoverServices } from '@/lib/api/browse';
import { readInitialDiscovery } from '@/lib/public/discovery';

const mockLocation = {
  regionConfirmed: false,
  location: {
    country: 'United States',
    city: 'New York',
    countryCode: 'US',
    source: 'ip',
    latitude: 40.71,
    longitude: -74.01,
    confirmed: false,
  },
};
let mockRunFocus = false;
jest.mock('@/contexts/location', () => ({ useLocation: () => mockLocation }));
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/hooks/use-records-view', () => ({ useRecordsView: () => ['rows', jest.fn()] }));
jest.mock('react-i18next', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    useLocalSearchParams: () => ({ locale: 'es' }),
    usePathname: () => '/es',
    useFocusEffect: (callback: () => void) =>
      React.useEffect(() => {
        if (mockRunFocus) return callback();
      }, [callback]),
  };
});
jest.mock('@/lib/api/attendance', () => ({ getOccurrenceFeed: jest.fn() }));
jest.mock('@/lib/api/browse', () => ({ getDiscoverServices: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn() } }));
jest.mock('@/lib/public/discovery', () => ({ readInitialDiscovery: jest.fn() }));
jest.mock('@/lib/seo/generator', () => ({ generateSeo: () => ({}) }));
jest.mock('@/lib/seo/available-locales', () => ({ availableLocales: () => ['en', 'es'] }));
jest.mock('@/components/seo-head', () => ({ SeoHead: () => null, SeoData: () => null }));
jest.mock('@/components/editorial-feed', () => ({ EditorialFeed: () => null }));
jest.mock('@/components/home-navigation', () => ({ HomeNavigation: () => null }));
jest.mock('@/components/my-places', () => ({ MyPlacesList: () => null }));
jest.mock('@/components/view-mode-toggle', () => ({ ViewModeToggle: () => null }));
jest.mock('@/components/subscription-promo-banner', () => ({
  SubscriptionPromoBanner: () => null,
}));
jest.mock('@/components/public-link', () => ({ PublicLink: (props: any) => props.children }));
jest.mock('@/components/refreshable', () => ({
  RefreshableScrollView: jest.requireActual('react-native').View,
}));
jest.mock('@/components/record-grid', () => ({
  RecordGrid: jest.requireActual('react-native').View,
}));
jest.mock('@/components/segmented-control', () => ({
  SegmentedControl: () => {
    const { Text } = jest.requireActual('react-native');
    return <Text>Date filters</Text>;
  },
}));
jest.mock('@/components/event-card', () => ({
  EventCard: (props: any) => {
    const { Text } = jest.requireActual('react-native');
    return <Text accessibilityLabel={props.href}>{props.occurrence.queueName}</Text>;
  },
}));
jest.mock('@/components/service-card', () => ({
  ServiceCard: (props: any) => {
    const { Text } = jest.requireActual('react-native');
    return <Text>{props.service.name}</Text>;
  },
}));

describe('localized public home without confirmed geodata', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRunFocus = false;
    mockLocation.regionConfirmed = false;
    mockLocation.location.latitude = 40.71;
    mockLocation.location.longitude = -74.01;
    jest.mocked(readInitialDiscovery).mockReturnValue({
      services: [{ id: 'service', name: 'Exported service' }],
      events: [{ id: 'soon', queueName: 'Chronological event' }],
      popular: [{ id: 'popular', queueName: 'Popular exported event', goingCount: 100 }],
      range: 'today',
    });
    jest.mocked(getDiscoverServices).mockRejectedValue(new Error('API offline'));
    jest.mocked(getOccurrenceFeed).mockRejectedValue(new Error('API offline'));
  });

  it('renders popular exported cards and locale links without IP confirmation or effects', async () => {
    const view = await render(<Home />);
    expect(view.getByText('home.mostAttended')).toBeTruthy();
    expect(view.getByLabelText('/es/events/popular')).toBeTruthy();
    expect(view.getByText('Exported service')).toBeTruthy();
    expect(view.getByText('home.bookServices')).toBeTruthy();
    expect(view.queryByText('Chronological event')).toBeNull();
    expect(view.queryByText('Date filters')).toBeNull();
    expect(readInitialDiscovery).toHaveBeenCalledWith('home:es');
    expect(getOccurrenceFeed).not.toHaveBeenCalled();
  });

  it('preserves exported popular cards on runtime failure and does not use unconfirmed IP coordinates', async () => {
    mockRunFocus = true;
    const view = await render(<Home />);
    await waitFor(() =>
      expect(getOccurrenceFeed).toHaveBeenCalledWith({ sort: 'popular', limit: 10, locale: 'es' }),
    );
    expect(getOccurrenceFeed).toHaveBeenCalledTimes(1);
    expect(getDiscoverServices).toHaveBeenCalledWith(null, null, 10, 'es');
    expect(view.getByText('Popular exported event')).toBeTruthy();
    expect(view.getByText('Exported service')).toBeTruthy();
  });

  it('retains exported services when the real helper receives a resolved PostgREST error', async () => {
    const query: Record<string, jest.Mock> = {};
    for (const method of ['select', 'eq', 'in', 'not', 'order', 'limit'])
      query[method] = jest.fn(() => query);
    Object.assign(query, {
      then: (resolve: (data: unknown) => void) =>
        resolve({
          data: null,
          error: { message: 'PostgREST unavailable' },
        }),
    });
    const from = jest.requireMock('@/lib/supabase').supabase.from as jest.Mock;
    from.mockReturnValue(query);
    jest
      .mocked(getDiscoverServices)
      .mockImplementation(jest.requireActual('@/lib/api/browse').getDiscoverServices);
    mockRunFocus = true;
    const view = await render(<Home />);
    await act(async () => {});
    expect(from).toHaveBeenCalledWith('queues_with_content');
    expect(view.getByText('Exported service')).toBeTruthy();
  });

  it('retains date segments for a visitor who has confirmed a region', async () => {
    mockLocation.regionConfirmed = true;
    const view = await render(<Home />);
    expect(view.getByText('home.happeningSoon')).toBeTruthy();
    expect(view.getByText('Date filters')).toBeTruthy();
    expect(view.getByText('Chronological event')).toBeTruthy();
    expect(view.getByText('home.bookNearby')).toBeTruthy();
  });

  it('reloads only nearby services when confirmed coordinates change', async () => {
    mockRunFocus = true;
    mockLocation.regionConfirmed = true;
    jest.mocked(getOccurrenceFeed).mockResolvedValue([]);
    jest.mocked(getDiscoverServices).mockResolvedValue([]);
    const view = await render(<Home />);
    await act(async () => {});
    const eventRequests = jest.mocked(getOccurrenceFeed).mock.calls.length;
    jest.mocked(getDiscoverServices).mockClear();
    mockLocation.location.latitude = 41;
    await view.rerender(<Home />);
    await waitFor(() => expect(getDiscoverServices).toHaveBeenCalledWith(41, -74.01, 10, 'es'));
    expect(getOccurrenceFeed).toHaveBeenCalledTimes(eventRequests);
  });
});
