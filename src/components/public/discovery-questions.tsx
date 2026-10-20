import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ThemedText } from '@/components/themed-text';
import { SeoData } from '@/components/seo-head';
import { Spacing } from '@/constants/theme';
import {
  discoveryAnswers,
  discoveryDocument,
  type DiscoveryInput,
  type DiscoveryDocument,
  type DiscoveryAnswer,
} from '@/lib/discoverability';
import { SITE_URL } from '@/lib/seo/site';

export function publicDiscoveryContent(input: DiscoveryInput, locale: string, t: TFunction) {
  const document = discoveryDocument(input, locale, SITE_URL);
  const answers = document.eligible
    ? discoveryAnswers(document).map((answer) => ({
        ...answer,
        question: t(`discoverability.questions.${answer.key}`),
        answer:
          answer.key === 'price' &&
          document.facts.some((fact) => fact.key === 'price' && fact.value === '0')
            ? t('discoverability.free')
            : answer.key === 'status'
              ? t('discoverability.cancelled')
              : answer.answer,
      }))
    : [];
  return { document, answers };
}

/** The exact same answers are used for visible content and FAQ JSON-LD. */
export function DiscoveryQuestions({
  document,
  answers,
}: {
  document: DiscoveryDocument;
  answers: DiscoveryAnswer[];
}) {
  const { t } = useTranslation();
  if (!document.eligible) return null;
  return (
    <>
      <SeoData cacheKey={`discovery:${document.kind}:${document.id}`} data={document} />
      {answers.length > 0 && (
        <View testID="discovery-questions" style={{ gap: Spacing.two, marginTop: Spacing.three }}>
          <ThemedText accessibilityRole="header" type="subtitle">
            {t('discoverability.publicQuestions')}
          </ThemedText>
          {answers.map((answer) => (
            <View key={answer.key} style={{ gap: Spacing.half }}>
              <ThemedText accessibilityRole="header" type="smallBold">
                {answer.question}
              </ThemedText>
              <ThemedText>{answer.answer}</ThemedText>
            </View>
          ))}
        </View>
      )}
    </>
  );
}
