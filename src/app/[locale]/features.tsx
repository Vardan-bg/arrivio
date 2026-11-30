import { lhref } from '@/lib/i18n/href';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';

import { AttndioLogo } from '@/components/attndio-logo';
import { Heading } from '@/components/heading';
import { LegalFooter } from '@/components/legal-footer';
import { PublicLink } from '@/components/public-link';
import { PublicNav } from '@/components/public/public-nav';
import { SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';

/** FAQ entries shown on the page AND emitted as FAQPage JSON-LD (must match). */
const FAQ_ITEMS = [1, 2, 3, 4] as const;

/**
 * Public marketing hub for the subscription plans (indexable). Spokes:
 * `/features/consumer` and `/features/owner`.
 */
export default function FeaturesHubScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const faq = FAQ_ITEMS.map((n) => ({
    question: t(`features.faq.q${n}`),
    answer: t(`features.faq.a${n}`),
  }));
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: '/features',
      name: t('features.title'),
      description: t('features.seoDescription'),
      faq,
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <SeoHead meta={meta} />
      <PublicNav />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.hero}>
          <AttndioLogo size={72} gradient />
          <Heading level={1} type="title">
            {t('features.title')}
          </Heading>
          <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
            {t('features.subtitle')}
          </ThemedText>
        </View>

        {(['consumer', 'owner'] as const).map((kind) => (
          <PublicLink
            key={kind}
            href={`${lhref('/features/', locale)}${kind}`}
            label={t(`features.${kind}.title`)}
          >
            <ThemedView style={[styles.card, { borderColor: theme.premium }]}>
              <View style={styles.cardHeader}>
                <AttndioLogo size={20} color={theme.premium} />
                <Heading level={2} type="subtitle" themeColor="premium">
                  {t(`features.${kind}.title`)}
                </Heading>
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                {t(`features.${kind}.intro`)}
              </ThemedText>
            </ThemedView>
          </PublicLink>
        ))}

        <ThemedView style={[styles.card, { borderColor: theme.border }]}>
          <Heading level={2} type="subtitle">
            {t('features.faq.title')}
          </Heading>
          {faq.map((item) => (
            <View key={item.question} style={styles.faqItem}>
              <Heading level={3} type="smallBold">
                {item.question}
              </Heading>
              <ThemedText type="small" themeColor="textSecondary">
                {item.answer}
              </ThemedText>
            </View>
          ))}
        </ThemedView>
        <LegalFooter locale={locale} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  hero: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.three },
  center: { textAlign: 'center' },
  card: { borderWidth: 1, borderRadius: Spacing.three, padding: Spacing.three, gap: Spacing.two },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  faqItem: { gap: Spacing.half },
});
