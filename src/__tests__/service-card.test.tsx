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
