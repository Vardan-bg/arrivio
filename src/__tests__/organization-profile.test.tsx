import { render } from '@testing-library/react-native';
import { OrganizationProfile } from '@/components/public/organization-profile';
import { PublicLink } from '@/components/public-link';
import type { PublicOrganization, PublicOrganizationOffering } from '@/lib/public/entities';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/entity-cover', () => ({ EntityCover: () => null }));
jest.mock('@/components/public-link', () => ({
  PublicLink: jest.fn(({ children }: { children: React.ReactNode }) => children),
}));
const offering = (id: string, mode = 'booking', status = 'active', visibility = 'listed') =>
  ({
    id,
    mode,
    status,
    visibility,
    default_locale: 'en',
    queue_translations: [{ locale: 'en', name: id }],
  }) as PublicOrganizationOffering;

it('shows only published booking services for a mixed organization with canonical locale links', async () => {
  const view = await render(
    <OrganizationProfile
      locale="es"
      org={
        {
          id: 'org',
          default_locale: 'en',
          category: 'education',
          organization_translations: [
            { locale: 'en', name: 'Studio', description: 'Local classes' },
          ],
          queues: [
            offering('service'),
            offering('series', 'attendance'),
            offering('private', 'booking', 'active', 'unlisted'),
            offering('paused', 'booking', 'paused'),
          ],
        } as PublicOrganization
      }
    />,
  );
  expect(view.getByText('Studio')).toBeTruthy();
  expect(view.getByText('Studio')).toHaveStyle({ fontSize: 32, lineHeight: 44 });
  expect(view.getByText('service')).toBeTruthy();
  expect(view.queryByText('series')).toBeNull();
  expect(view.queryByText('private')).toBeNull();
  expect(view.queryByText('paused')).toBeNull();
  expect(jest.mocked(PublicLink).mock.calls.map(([props]) => props.href)).toEqual([
    '/es/queues/service',
  ]);
});
