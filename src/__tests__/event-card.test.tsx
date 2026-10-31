import { render } from '@testing-library/react-native';

import { EventCard } from '@/components/event-card';
import type { DiscoveryOccurrence } from '@/lib/api/attendance';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/entity-cover', () => ({ EntityCover: () => null }));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const occurrence = (values: Partial<DiscoveryOccurrence>): DiscoveryOccurrence => ({
  id: 'occurrence',
  queueId: 'queue',
  queueName: 'Event',
  description: null,
  category: 'community',
  organizationName: 'Organizer',
  address: null,
  city: null,
  country: null,
  latitude: null,
  longitude: null,
  coverImageUrl: null,
  startsAt: '2026-11-07T12:00:00.000Z',
  endsAt: '2026-11-07T13:00:00.000Z',
  timezone: 'UTC',
  capacity: null,
  goingCount: 0,
  ...values,
});

it('localizes a country-only editorial location but leaves attendance content untouched', async () => {
  const editorial = await render(
    <EventCard
      occurrence={occurrence({ editorialId: 'editorial', country: 'DE' })}
      href="/news/editorial"
      locale="en"
    />,
  );
  expect(editorial.getByText('Germany')).toBeTruthy();

  const attendance = await render(
    <EventCard
      occurrence={occurrence({ country: 'DE' })}
      href="/events/occurrence"
      locale="en"
    />,
  );
  expect(attendance.getByText('DE')).toBeTruthy();
});
