import { render } from '@testing-library/react-native';

import { ServiceCard } from '@/components/service-card';
import type { ServiceDiscoverItem } from '@/lib/api/browse';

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

const service = (values: Partial<ServiceDiscoverItem>): ServiceDiscoverItem => ({
  id: 'service',
  name: 'Clinic',
  description: null,
  category: 'health',
  coverImageUrl: null,
  organizationName: 'Org',
  countryCode: 'AM',
  city: 'Yerevan',
  latitude: null,
  longitude: null,
  waitingCount: 0,
  distanceKm: null,
  ...values,
});

it('labels the native link with every visible card string', async () => {
  mockLabels.length = 0;
  await render(<ServiceCard service={service({ waitingCount: 4 })} href="/en/queues/service" />);
  const label = mockLabels.at(-1) ?? '';
  for (const part of ['Clinic', 'Org', 'home.waiting']) {
    expect(label).toContain(part);
  }
});

it('shows a single ellipsized description when enabled', async () => {
  mockLabels.length = 0;
  const description = 'A description that can be longer than the card';
  const screen = await render(
    <ServiceCard service={service({ description })} href="/en/queues/service" showDescription />,
  );
  expect(screen.getByText(description).props).toMatchObject({
    numberOfLines: 1,
    ellipsizeMode: 'tail',
  });
  expect(mockLabels.at(-1)).toContain(description);
});

it('omits the description by default', async () => {
  const screen = await render(
    <ServiceCard service={service({ description: 'Details' })} href="/en/queues/service" />,
  );
  expect(screen.queryByText('Details')).toBeNull();
});
