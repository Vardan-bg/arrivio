import { useTranslation } from 'react-i18next';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Heading } from '@/components/heading';
import { PublicLink } from '@/components/public-link';
import { PublicShell } from '@/components/public/public-shell';
import { SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { lhref } from '@/lib/i18n/href';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';

export type LandingKind = 'queue' | 'booking' | 'event';

const FAQ_COUNTS: Record<LandingKind, number> = { queue: 7, booking: 4, event: 4 };

const OTHER_PAGES: { kind: LandingKind; path: string; labelKey: string }[] = [
  { kind: 'queue', path: '/queue-management', labelKey: 'marketing.common.otherQueue' },
  { kind: 'booking', path: '/appointment-booking', labelKey: 'marketing.common.otherBooking' },
  { kind: 'event', path: '/event-registration', labelKey: 'marketing.common.otherEvent' },
];

/**
 * Shared public landing page for a product use case. One template keeps the
 * metadata, visible FAQ and FAQPage/SoftwareApplication JSON-LD in lockstep:
 * Google ignores markup whose questions are not rendered on the page.
 */
export function MarketingLandingPage({
  kind,
  path,
  locale: localeProp,
}: {
  kind: LandingKind;
  path: string;
  locale?: string;
}) {
  const { t } = useTranslation();
  const { locale: routeLocale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const locale = localeProp ?? routeLocale;
  const theme = useTheme();
  const featureKeys = [1, 2, 3, 4] as const;
  const faq = Array.from({ length: FAQ_COUNTS[kind] }, (_, index) => {
    const n = index + 1;
    return {
      question: t(`marketing.${kind}.faq${n}q`),
      answer: t(`marketing.${kind}.faq${n}a`),
    };
  });
  const title = t(`marketing.${kind}.h1`);
  const intro = t(`marketing.${kind}.intro`);
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path,
      name: t(`marketing.${kind}.seoTitle`),
      description: t(`marketing.${kind}.seoDescription`),
      faq,
      softwareApplication: {
        features: featureKeys.map((n) => t(`marketing.${kind}.feature${n}Title`)),
      },
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <PublicShell title={title} description={intro}>
      <SeoHead meta={meta} />

      <ThemedText type="smallBold" themeColor="link">
        {t('marketing.common.freeTitle')}
      </ThemedText>

      <View style={styles.features}>
        {featureKeys.map((n) => (
          <ThemedView key={n} style={[styles.feature, { borderColor: theme.border }]}>
            <ThemedText type="smallBold">{t(`marketing.${kind}.feature${n}Title`)}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t(`marketing.${kind}.feature${n}Desc`)}
            </ThemedText>
          </ThemedView>
        ))}
      </View>

      <ThemedView style={[styles.freeCard, { borderColor: theme.premium }]}>
        <ThemedText type="subtitle" style={{ color: theme.premium }}>
          {t('marketing.common.freeTitle')}
        </ThemedText>
        <ThemedText type="small">{t('marketing.common.freeBody')}</ThemedText>
        {[1, 2, 3].map((n) => (
          <ThemedText key={n} type="small" themeColor="textSecondary">
            {`• ${t(`marketing.${kind}.free${n}`)}`}
          </ThemedText>
        ))}
        <ThemedText type="small" themeColor="textSecondary">
          {t('marketing.common.personalNote')}
        </ThemedText>
      </ThemedView>

      <View style={styles.actions}>
        <Button
          title={t('marketing.common.cta')}
          href={lhref('/owner/register', locale) as never}
        />
        <Button
          title={t('marketing.common.ctaSecondary')}
          variant="secondary"
          href={lhref('/how-it-works', locale) as never}
        />
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.common.moreTitle')}
        </Heading>
        <ThemedText type="small" themeColor="textSecondary">
          {t('marketing.common.moreBody')}
        </ThemedText>
        <View style={styles.related}>
          {OTHER_PAGES.filter((page) => page.kind !== kind).map((page) => (
            <PublicLink key={page.kind} href={lhref(page.path, locale)} label={t(page.labelKey)}>
              <ThemedText type="linkPrimary">{t(page.labelKey)}</ThemedText>
            </PublicLink>
          ))}
          <PublicLink
            href={lhref('/pricing', locale)}
            label={t('marketing.common.pricingLink')}
          >
            <ThemedText type="linkPrimary">{t('marketing.common.pricingLink')}</ThemedText>
          </PublicLink>
        </View>
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.common.faqTitle')}
        </Heading>
        {faq.map((item) => (
          <View key={item.question} style={styles.faqItem}>
            <ThemedText type="smallBold">{item.question}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {item.answer}
            </ThemedText>
          </View>
        ))}
      </View>
    </PublicShell>
  );
}

const styles = StyleSheet.create({
  features: { gap: Spacing.two },
  feature: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.half,
  },
  freeCard: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  section: { gap: Spacing.two, marginTop: Spacing.three },
  related: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  faqItem: { gap: Spacing.half },
});
