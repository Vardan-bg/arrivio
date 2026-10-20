import { createElement } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import CircleQuestionMark from 'lucide-react-native/icons/circle-question-mark';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ThemedText } from '@/components/themed-text';
import { SeoData } from '@/components/seo-head';
import { Spacing } from '@/constants/theme';
import {
  discoveryDocument,
  publicHttpUrl,
  type DiscoveryInput,
  type DiscoveryDocument,
  type DiscoveryAnswer,
} from '@/lib/discoverability';
import { localizedDiscoveryAnswers } from '@/lib/discovery-answers';
import { SITE_URL } from '@/lib/seo/site';
import { useTheme } from '@/hooks/use-theme';

export function publicDiscoveryContent(input: DiscoveryInput, locale: string, t: TFunction) {
  const document = discoveryDocument(input, locale, SITE_URL);
  // Public readers decide access. Disabling search indexing must not remove
  // useful public information from the human-facing page.
  const answers = localizedDiscoveryAnswers(document, t);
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
  return (
    <>
      {document.eligible && (
        <SeoData cacheKey={`discovery:${document.kind}:${document.id}`} data={document} />
      )}
      {answers.length > 0 && <DiscoveryQuestionCard answers={answers} />}
    </>
  );
}

export function DiscoveryQuestionCard({ answers }: { answers: DiscoveryAnswer[] }) {
  const theme = useTheme();
  return (
    <View
      testID="discovery-question-card"
      style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
    >
      <DiscoveryAnswerList answers={answers} />
    </View>
  );
}

function AnswerValue({ answer }: { answer: DiscoveryAnswer }) {
  const theme = useTheme();
  const href =
    answer.key === 'website'
      ? publicHttpUrl(answer.answer)
      : answer.key === 'email' && /^[^\s@?<>]+@[^\s@?<>]+\.[^\s@?<>]+$/.test(answer.answer)
        ? `mailto:${encodeURIComponent(answer.answer)}`
        : answer.key === 'phone' && /^[+\d() .-]{3,80}$/.test(answer.answer)
          ? `tel:${answer.answer.replace(/[^+\d]/g, '')}`
          : null;
  const value = (
    <ThemedText selectable style={href ? { color: theme.primary } : undefined}>
      {answer.answer}
    </ThemedText>
  );
  if (!href) return value;
  if (Platform.OS === 'web')
    return createElement(
      'a',
      {
        href,
        style: { textDecoration: 'none', color: 'inherit' },
        ...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {}),
      },
      value,
    );
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => void Linking.openURL(href).catch(() => undefined)}
    >
      {value}
    </Pressable>
  );
}

/** Always expanded so the same public text is readable without JavaScript. */
export function DiscoveryAnswerList({ answers }: { answers: DiscoveryAnswer[] }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View testID="discovery-questions" style={{ gap: Spacing.two }}>
      <View style={styles.heading}>
        <CircleQuestionMark size={22} color={theme.primary} accessible={false} />
        <ThemedText accessibilityRole="header" type="subtitle" style={{ flexShrink: 1 }}>
          {t('discoverability.publicQuestions')}
        </ThemedText>
      </View>
      {answers.map((answer, index) => (
        <View
          key={answer.key}
          style={[styles.answer, { borderColor: theme.border }, index > 0 && styles.divider]}
        >
          <ThemedText accessibilityRole="header" type="smallBold">
            {answer.question}
          </ThemedText>
          <AnswerValue answer={answer} />
        </View>
      ))}
      {!answers.length && <ThemedText>{t('attendancePage.faq.empty')}</ThemedText>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: Spacing.three, padding: Spacing.three },
  heading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  answer: { gap: Spacing.one },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.two },
});
