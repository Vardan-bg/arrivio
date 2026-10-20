import { render } from '@testing-library/react-native';
import {
  DiscoveryQuestions,
  publicDiscoveryContent,
} from '@/components/public/discovery-questions';
import { createInstance } from 'i18next';
import en from '@/i18n/locales/en.json';
import { faqJsonLd } from '@/lib/seo/jsonld';
import { serializePublicJson } from '@/components/seo-head';
import type { DiscoveryDocument } from '@/lib/discoverability';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

it('uses exactly the visible answers as structured FAQ content', async () => {
  const answers = [{ key: 'location', question: 'Where?', answer: '12 Main Street' }];
  const document = {
    schemaVersion: 1,
    kind: 'queue',
    id: 'one',
    eligible: true,
  } as DiscoveryDocument;
  const screen = await render(<DiscoveryQuestions document={document} answers={answers} />);
  expect(screen.getByText('Where?')).toBeTruthy();
  expect(screen.getByText('12 Main Street')).toBeTruthy();
  expect(
    (faqJsonLd(answers, 'en').mainEntity as { acceptedAnswer: { text: string } }[])[0]
      .acceptedAnswer.text,
  ).toBe('12 Main Street');
});

it('cannot close a JSON script element with organizer-provided text', () => {
  const value = { description: '</script><script>alert("x")</script>&' };
  const serialized = serializePublicJson(value);
  expect(serialized).not.toContain('</script>');
  expect(JSON.parse(serialized)).toEqual(value);
});

it('keeps readable public information visible when the owner disables search indexing', async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'en', resources: { en: { translation: en } } });
  const content = publicDiscoveryContent(
    {
      kind: 'organization',
      organization: {
        id: 'unindexed',
        status: 'confirmed',
        is_indexable: false,
        default_locale: 'en',
        organization_translations: [{ locale: 'en', name: 'Studio', address: '12 Main Street' }],
        contact_email: 'hello@example.test',
      },
    },
    'en',
    i18n.t,
  );
  expect(content.document.eligible).toBe(false);
  const view = await render(<DiscoveryQuestions {...content} />);
  expect(view.getByText('12 Main Street')).toBeTruthy();
  expect(view.getByText('hello@example.test')).toBeTruthy();
});

it('adds only authored organization information and valid public contacts to the FAQ', async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'en', resources: { en: { translation: en } } });
  const organization = {
    id: 'org',
    status: 'confirmed',
    is_indexable: true,
    default_locale: 'en',
    organization_translations: [
      { locale: 'en', name: 'Studio', description: 'Local craft workshops', city: 'Yerevan' },
    ],
    contact_phone: '+374 10 123456',
    contact_email: 'hello@example.test',
    website: 'https://example.test',
  };
  const content = publicDiscoveryContent({ kind: 'organization', organization }, 'en', i18n.t);
  expect(content.answers.map((answer) => answer.key)).toEqual([
    'location',
    'description',
    'phone',
    'email',
    'website',
  ]);
  const view = await render(<DiscoveryQuestions {...content} />);
  expect(view.getByTestId('discovery-question-card')).toBeTruthy();
  expect(view.getByText('hello@example.test')).toBeTruthy();
  expect(view.getByText('https://example.test/')).toBeTruthy();
  expect(faqJsonLd(content.answers, 'en').mainEntity).toHaveLength(5);
  const invalid = publicDiscoveryContent(
    {
      kind: 'organization',
      organization: {
        ...organization,
        contact_phone: '<script>',
        contact_email: 'bad?subject=Injected',
        website: 'javascript:alert(1)',
      },
    },
    'en',
    i18n.t,
  );
  expect(invalid.answers.map((answer) => answer.key)).toEqual(['location', 'description']);
});
