import { render } from '@testing-library/react-native';
import { generateSeo } from '@/lib/seo/generator';
import { publicDiscoveryContent } from '@/components/public/discovery-questions';
import { createInstance } from 'i18next';
import en from '@/i18n/locales/en.json';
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
  expect(view.getByTestId('organization-description').props.children).toBe('Local classes');
  expect(view.getByText('service')).toBeTruthy();
  expect(view.queryByText('series')).toBeNull();
  expect(view.queryByText('private')).toBeNull();
  expect(view.queryByText('paused')).toBeNull();
  expect(jest.mocked(PublicLink).mock.calls.map(([props]) => props.href)).toEqual([
    '/es/queues/service',
  ]);
});

it('uses the same real description in public UI, SEO and GEO with per-field locale fallback', async () => {
  const description = 'Community classes.\nSmall groups taught by local artists.';
  const org = {
    id: 'org',
    status: 'confirmed',
    is_indexable: true,
    default_locale: 'en',
    queues: [],
    organization_translations: [
      { locale: 'en', name: 'Studio', description },
      { locale: 'es', name: 'Estudio', description: '   ' },
    ],
  } as unknown as PublicOrganization;
  const view = await render(<OrganizationProfile org={org} locale="es" />);
  expect(view.getByTestId('organization-description').props.children).toBe(description);
  const meta = generateSeo({
    entity: { kind: 'organization', org },
    locale: 'es',
    availableLocales: ['en', 'es'],
  });
  expect(meta.description).toBe(description.replace(/\s+/g, ' '));
  expect(meta.jsonLd.find((node) => node['@type'] === 'Organization')?.description).toBe(
    description,
  );
  const i18n = createInstance();
  await i18n.init({ lng: 'en', resources: { en: { translation: en } } });
  const { document } = publicDiscoveryContent(
    { kind: 'organization', organization: org },
    'es',
    i18n.t,
  );
  expect(document.facts.find((fact) => fact.key === 'description')).toMatchObject({
    value: description,
    sourceLocale: 'en',
  });
});

it('does not invent a public description when the owner supplied none', async () => {
  const org = {
    id: 'org',
    status: 'confirmed',
    is_indexable: true,
    default_locale: 'en',
    queues: [],
    organization_translations: [{ locale: 'en', name: 'Studio', description: '' }],
  } as unknown as PublicOrganization;
  const view = await render(<OrganizationProfile org={org} locale="en" />);
  expect(view.queryByTestId('organization-description')).toBeNull();
  const meta = generateSeo({
    entity: { kind: 'organization', org },
    locale: 'en',
    availableLocales: ['en'],
  });
  expect(meta.jsonLd.find((node) => node['@type'] === 'Organization')).not.toHaveProperty(
    'description',
  );
});
