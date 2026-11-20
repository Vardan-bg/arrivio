import { useTranslation } from 'react-i18next';
import { Redirect, useLocalSearchParams } from 'expo-router';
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
import { SOLUTION_PAGES, isSolutionIndustry } from '@/lib/marketing/solutions';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';

export function generateStaticParams({ params }: { params: { locale: string } }) {
  return SOLUTION_PAGES.map((page) => ({ locale: params.locale, industry: page.slug }));
}

const FAQ_KEYS = [1, 2, 3] as const;

/**
 * One indexable page per industry. The visible FAQ and FAQPage JSON-LD are
 * generated from the same array so the structured data never invents content.
 */
export default function SolutionIndustryScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { industry = '', locale = 'en' } = useLocalSearchParams<{
    industry: string;
    locale: string;
  }>();
  if (!isSolutionIndustry(industry)) {
    return <Redirect href={lhref('/solutions', locale) as never} />;
  }
  const page = SOLUTION_PAGES.find((item) => item.slug === industry)!;
  const bullets = [1, 2, 3].map((n) => t(`marketing.solutions.${industry}.bullet${n}`));
  const faq = FAQ_KEYS.map((n) => ({
    question: t(`marketing.solutions.faq${n}q`),
    answer: t(`marketing.solutions.faq${n}a`),
  }));
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: page.path,
      name: t(`marketing.solutions.${industry}.seoTitle`),
      description: t(`marketing.solutions.${industry}.seoDescription`),
      faq,
      softwareApplication: { features: bullets },
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <PublicShell
      title={t(`marketing.solutions.${industry}.h1`)}
      description={t(`marketing.solutions.${industry}.intro`)}
    >
      <SeoHead meta={meta} />

      <ThemedView style={[styles.free, { borderColor: theme.premium }]}>
        <ThemedText type="smallBold" themeColor="premium">
          {t('marketing.common.freeTitle')}
        </ThemedText>
        <ThemedText type="small">{t('marketing.solutions.freeNote')}</ThemedText>
      </ThemedView>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.common.moreTitle')}
        </Heading>
        {bullets.map((bullet) => (
          <ThemedText key={bullet} type="small" themeColor="textSecondary">
            {`• ${bullet}`}
          </ThemedText>
        ))}
      </View>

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

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.solutions.productTitle')}
        </Heading>
        <View style={styles.related}>
          {[
            ['/queue-management', 'marketing.common.otherQueue'],
            ['/appointment-booking', 'marketing.common.otherBooking'],
            ['/event-registration', 'marketing.common.otherEvent'],
            ['/pricing', 'marketing.common.pricingLink'],
          ].map(([path, labelKey]) => (
            <PublicLink key={path} href={lhref(path, locale)} label={t(labelKey)}>
              <ThemedText type="linkPrimary">{t(labelKey)}</ThemedText>
            </PublicLink>
          ))}
        </View>
      </View>
    </PublicShell>
  );
}

const styles = StyleSheet.create({
  free: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  section: { gap: Spacing.two, marginTop: Spacing.three },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginTop: Spacing.three },
  related: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  faqItem: { gap: Spacing.half },
});
