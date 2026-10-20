import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ThemedText } from '@/components/themed-text';
import { SeoData } from '@/components/seo-head';
import { Spacing } from '@/constants/theme';
import {
  discoveryDocument,
  type DiscoveryInput,
  type DiscoveryDocument,
  type DiscoveryAnswer,
} from '@/lib/discoverability';
import { localizedDiscoveryAnswers } from '@/lib/discovery-answers';
import { SITE_URL } from '@/lib/seo/site';

export function publicDiscoveryContent(input: DiscoveryInput, locale: string, t: TFunction) {
  const document = discoveryDocument(input, locale, SITE_URL);
  const answers = document.eligible ? localizedDiscoveryAnswers(document, t) : [];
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
  if (!document.eligible) return null;
  return (
    <>
      <SeoData cacheKey={`discovery:${document.kind}:${document.id}`} data={document} />
      {answers.length > 0 && (
        <View style={{ marginTop: Spacing.three }}>
          <DiscoveryAnswerList answers={answers} />
        </View>
      )}
    </>
  );
}

/** Always expanded so the same public text is readable without JavaScript. */
export function DiscoveryAnswerList({ answers }: { answers: DiscoveryAnswer[] }) {
  const { t } = useTranslation();
  return (
    <View testID="discovery-questions" style={{ gap: Spacing.two }}>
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
      {!answers.length && <ThemedText>{t('attendancePage.faq.empty')}</ThemedText>}
    </View>
  );
}
