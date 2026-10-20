import { render } from '@testing-library/react-native';
import { DiscoveryQuestions } from '@/components/public/discovery-questions';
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
