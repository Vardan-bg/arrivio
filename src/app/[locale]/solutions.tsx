import { useTranslation } from 'react-i18next';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Heading } from '@/components/heading';
import { PublicLink } from '@/components/public-link';
import { PublicShell } from '@/components/public/public-shell';
import { SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { lhref } from '@/lib/i18n/href';
import { SOLUTION_PAGES } from '@/lib/marketing/solutions';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';

const PRODUCTS = [
  { path: '/queue-management', titleKey: 'marketing.solutions.productQueue', descKey: 'marketing.solutions.productQueueDesc' },
  { path: '/appointment-booking', titleKey: 'marketing.solutions.productBooking', descKey: 'marketing.solutions.productBookingDesc' },
  { path: '/event-registration', titleKey: 'marketing.solutions.productEvent', descKey: 'marketing.solutions.productEventDesc' },
] as const;

/** Crawlable hub for the product and industry landing pages. */
export default function SolutionsHubScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: '/solutions',
      name: t('marketing.solutions.hubTitle'),
      description: t('marketing.solutions.hubDescription'),
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <PublicShell
      title={t('marketing.solutions.hubTitle')}
      description={t('marketing.solutions.hubDescription')}
    >
      <SeoHead meta={meta} />

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.solutions.productTitle')}
        </Heading>
        {PRODUCTS.map((product) => (
          <PublicLink
            key={product.path}
            href={lhref(product.path, locale)}
            label={t(product.titleKey)}
          >
            <ThemedView style={[styles.card, { borderColor: theme.border }]}>
              <ThemedText type="smallBold">{t(product.titleKey)}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t(product.descKey)}
              </ThemedText>
            </ThemedView>
          </PublicLink>
        ))}
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.solutions.industryTitle')}
        </Heading>
        {SOLUTION_PAGES.map((page) => (
          <PublicLink key={page.slug} href={lhref(page.path, locale)} label={t(page.labelKey)}>
            <ThemedView style={[styles.card, { borderColor: theme.border }]}>
              <ThemedText type="smallBold">{t(page.labelKey)}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t(page.summaryKey)}
              </ThemedText>
            </ThemedView>
          </PublicLink>
        ))}
      </View>

      <ThemedView style={[styles.free, { borderColor: theme.premium }]}>
        <ThemedText type="smallBold" themeColor="premium">
          {t('marketing.common.freeTitle')}
        </ThemedText>
        <ThemedText type="small">{t('marketing.solutions.freeNote')}</ThemedText>
        <PublicLink href={lhref('/pricing', locale)} label={t('marketing.common.pricingLink')}>
          <ThemedText type="linkPrimary">{t('marketing.common.pricingLink')}</ThemedText>
        </PublicLink>
      </ThemedView>
    </PublicShell>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.two, marginTop: Spacing.three },
  card: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.half,
  },
  free: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
    marginTop: Spacing.three,
  },
});
