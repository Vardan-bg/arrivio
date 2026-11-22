import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import Home from '@/app/[locale]/index';
import { getOccurrenceFeed } from '@/lib/api/attendance';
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
    router: { push: jest.fn() },
    useFocusEffect: (callback: () => void) =>
      React.useEffect(() => {
        if (mockRunFocus) return callback();
      }, [callback]),
  };
});
jest.mock('@/lib/api/attendance', () => ({ getOccurrenceFeed: jest.fn() }));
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

function popularEvent(id: string, queueName: string) {
  return {
    id,
    queueId: null,
    queueName,
    description: null,
    category: 'community',
    organizationName: 'Demo Clinic',
    address: null,
    city: null,
    country: null,
    latitude: null,
    longitude: null,
    coverImageUrl: null,
    startsAt: '2026-12-12T10:00:00.000Z',
    endsAt: '2026-12-12T16:00:00.000Z',
    timezone: 'UTC',
    capacity: 100,
    goingCount: 1,
  };
}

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
    jest.mocked(getOccurrenceFeed).mockRejectedValue(new Error('API offline'));
  });

  it('renders popular exported cards and locale links without IP confirmation or effects', async () => {
    const view = await render(<Home />);
    expect(view.getByText('home.mostAttended')).toBeTruthy();
    expect(view.getByLabelText('/es/events/popular')).toBeTruthy();
    expect(view.getByText('home.categoriesTitle')).toBeTruthy();
    expect(view.getByPlaceholderText('home.searchPlaceholder')).toBeTruthy();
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
    expect(view.getByText('Popular exported event')).toBeTruthy();
  });

  it('sends a name search to the browse search page', async () => {
    const push = jest.requireMock('expo-router').router.push as jest.Mock;
    const view = await render(<Home />);
    await act(async () => {
      fireEvent.changeText(view.getByPlaceholderText('home.searchPlaceholder'), 'Play Tester');
    });
    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'home.searchButton' }));
    });
    expect(push).toHaveBeenCalledWith('/es/browse/search?q=Play%20Tester');
  });

  it('retains date segments for a visitor who has confirmed a region', async () => {
    mockLocation.regionConfirmed = true;
    const view = await render(<Home />);
    expect(view.getByText('home.happeningSoon')).toBeTruthy();
    expect(view.getByText('Date filters')).toBeTruthy();
    expect(view.getByText('Chronological event')).toBeTruthy();
  });

  it('uses country-scoped popular events when the country has results', async () => {
    mockRunFocus = true;
    mockLocation.regionConfirmed = true;
    mockLocation.location.countryCode = 'US';
    jest.mocked(getOccurrenceFeed).mockImplementation(async (params) => {
      if (params?.sort === 'popular' && params.country === 'US') {
        return [popularEvent('country', 'Country popular')];
      }
      if (params?.sort === 'popular') return [popularEvent('global', 'Global popular')];
      return [];
    });
    const view = await render(<Home />);
    await waitFor(() => expect(view.getByText('Country popular')).toBeTruthy());
    expect(getOccurrenceFeed).toHaveBeenCalledWith({
      sort: 'popular',
      limit: 10,
      country: 'US',
      locale: 'es',
    });
  });

  it('falls back to global popular events when the country list is empty', async () => {
    mockRunFocus = true;
    mockLocation.regionConfirmed = true;
    mockLocation.location.countryCode = 'US';
    jest.mocked(getOccurrenceFeed).mockImplementation(async (params) => {
      if (params?.sort === 'popular' && params.country === 'US') return [];
      if (params?.sort === 'popular') return [popularEvent('global', 'Global popular')];
      return [];
    });
    const view = await render(<Home />);
    await waitFor(() => expect(view.getByText('Global popular')).toBeTruthy());
    expect(getOccurrenceFeed).toHaveBeenCalledWith({
      sort: 'popular',
      limit: 10,
      locale: 'es',
    });
  });

  it('does not refetch events when only coordinates change', async () => {
    mockRunFocus = true;
    mockLocation.regionConfirmed = true;
    jest.mocked(getOccurrenceFeed).mockResolvedValue([]);
    const view = await render(<Home />);
    await act(async () => {});
    const eventRequests = jest.mocked(getOccurrenceFeed).mock.calls.length;
    mockLocation.location.latitude = 41;
    await view.rerender(<Home />);
    expect(getOccurrenceFeed).toHaveBeenCalledTimes(eventRequests);
  });
});
