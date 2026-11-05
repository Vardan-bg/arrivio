import { render } from '@testing-library/react-native';

import { EventCard } from '@/components/event-card';
import type { DiscoveryOccurrence } from '@/lib/api/attendance';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/entity-cover', () => ({ EntityCover: () => null }));
const mockLabels: string[] = [];
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children, label }: { children: React.ReactNode; label?: string }) => {
    if (label) mockLabels.push(label);
    return children;
  },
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
    <EventCard occurrence={occurrence({ country: 'DE' })} href="/events/occurrence" locale="en" />,
  );
  expect(attendance.getByText('DE')).toBeTruthy();
  expect(attendance.queryByText('editorial.bookingUnavailable')).toBeNull();
  expect(editorial.getByText('editorial.bookingUnavailable')).toBeTruthy();
  expect(mockLabels).toContainEqual(expect.stringContaining('editorial.bookingUnavailable'));
});

it('labels the native link with every visible card string', async () => {
  mockLabels.length = 0;
  await render(
    <EventCard
      occurrence={occurrence({
        queueName: 'Movie Premiere',
        city: 'Yerevan',
        organizationName: 'CineStar',
        goingCount: 3,
      })}
      href="/events/occurrence"
      locale="en"
    />,
  );
  const label = mockLabels.at(-1) ?? '';
  for (const part of ['Movie Premiere', 'Yerevan', 'CineStar', 'home.free', 'home.going']) {
    expect(label).toContain(part);
  }
});

it('shows a single ellipsized description when enabled', async () => {
  mockLabels.length = 0;
  const description = 'A description that can be longer than the card';
  const screen = await render(
    <EventCard
      occurrence={occurrence({ description })}
      href="/en/events/occurrence"
      locale="en"
      showDescription
    />,
  );
  expect(screen.getByText(description).props).toMatchObject({
    numberOfLines: 1,
    ellipsizeMode: 'tail',
  });
  expect(mockLabels.at(-1)).toContain(description);
});

it('omits the description by default', async () => {
  const screen = await render(
    <EventCard
      occurrence={occurrence({ description: 'Details' })}
      href="/en/events/occurrence"
      locale="en"
    />,
  );
  expect(screen.queryByText('Details')).toBeNull();
});
