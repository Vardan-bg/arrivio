import { render, waitFor } from '@testing-library/react-native';

import BrowseSearchScreen from '@/app/[locale]/browse/search';
import { getOccurrenceFeed } from '@/lib/api/attendance';
import { getDiscoverServices } from '@/lib/api/browse';

const mockLocation = {
  regionConfirmed: true,
  location: { country: 'United Kingdom', countryCode: 'GB' },
};

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ q: 'Test', locale: 'en' }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/contexts/location', () => ({ useLocation: () => mockLocation }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/no-index-head', () => ({ NoIndexHead: () => null }));
jest.mock('@/components/public/public-nav', () => ({ PublicNav: () => null }));
jest.mock('@/lib/api/attendance', () => ({ getOccurrenceFeed: jest.fn() }));
jest.mock('@/lib/api/browse', () => ({ getDiscoverServices: jest.fn() }));
jest.mock('@/lib/i18n/href', () => ({ lhref: (path: string) => `/en${path}` }));
jest.mock('@/components/service-card', () => {
  const { Text } = jest.requireActual('react-native');
  return { ServiceCard: ({ service }: { service: { name: string } }) => <Text>{service.name}</Text> };
});
jest.mock('@/components/event-card', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    EventCard: ({ occurrence }: { occurrence: { queueName: string } }) => (
      <Text>{occurrence.queueName}</Text>
    ),
  };
});

const service = (id: string, name: string, countryCode: string) => ({
  id,
  name,
  description: null,
  category: 'healthcare',
  coverImageUrl: null,
  organizationName: 'Demo Clinic',
  countryCode,
  city: 'London',
  latitude: 51.5,
  longitude: -0.12,
  waitingCount: 0,
  distanceKm: null,
});

const event = (id: string, queueName: string, country: string) => ({
  id,
  queueId: id,
  queueName,
  description: null,
  category: 'community',
  organizationName: 'Demo Clinic',
  address: null,
  city: 'London',
  country,
  latitude: null,
  longitude: null,
  coverImageUrl: null,
  startsAt: '2026-12-12T10:00:00.000Z',
  endsAt: '2026-12-12T16:00:00.000Z',
  timezone: 'Europe/London',
  capacity: 100,
  goingCount: 0,
});

it('searches globally, keeps the country first and marks other countries inactive', async () => {
  jest
    .mocked(getDiscoverServices)
    .mockResolvedValue([
      service('gb', 'Test GB queue', 'GB') as never,
      service('us', 'Test US queue', 'US') as never,
    ]);
  jest.mocked(getOccurrenceFeed).mockResolvedValue([
    event('gb-event', 'Test GB event', 'United Kingdom') as never,
    event('us-event', 'Test US event', 'United States') as never,
  ]);

  const view = await render(<BrowseSearchScreen />);
  await waitFor(() => expect(view.getByText('Test GB queue')).toBeTruthy());

  expect(getDiscoverServices).toHaveBeenCalledWith(null, null, 100, 'en');
  expect(getOccurrenceFeed).toHaveBeenCalledWith({
    period: 'upcoming',
    limit: 100,
    locale: 'en',
  });
  expect(view.getByText('Test GB event')).toBeTruthy();
  expect(view.getAllByText('home.inAnotherCountry')).toHaveLength(2);
});
