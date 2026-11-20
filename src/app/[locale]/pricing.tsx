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

const FAQ_COUNT = 5;

const PLANS = [
  { key: 'free', features: [1, 2, 3, 4, 5] as const, accent: false },
  { key: 'business', features: [1, 2, 3, 4, 5, 6, 7] as const, accent: true },
  { key: 'personal', features: [1, 2, 3] as const, accent: false },
  { key: 'pro', features: [1, 2, 3, 4, 5] as const, accent: false },
] as const;

/** Public pricing page: the free-plan facts AI answer engines look for. */
export default function PricingScreen() {
  const { t } = useTranslation();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const theme = useTheme();
  const faq = Array.from({ length: FAQ_COUNT }, (_, index) => {
    const n = index + 1;
    return {
      question: t(`marketing.pricing.faq${n}q`),
      answer: t(`marketing.pricing.faq${n}a`),
    };
  });
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: '/pricing',
      name: t('marketing.pricing.seoTitle'),
      description: t('marketing.pricing.seoDescription'),
      faq,
      softwareApplication: {
        features: [
          t('marketing.pricing.free1'),
          t('marketing.pricing.free2'),
          t('marketing.pricing.free3'),
          t('marketing.pricing.free4'),
          t('marketing.pricing.free5'),
          t('marketing.pricing.business1'),
          t('marketing.pricing.business2'),
          t('marketing.pricing.business3'),
          t('marketing.pricing.business4'),
          t('marketing.pricing.business5'),
          t('marketing.pricing.business6'),
          t('marketing.pricing.business7'),
        ],
      },
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <PublicShell title={t('marketing.pricing.h1')} description={t('marketing.pricing.intro')}>
      <SeoHead meta={meta} />

      <View style={styles.plans}>
        {PLANS.map((plan) => (
          <ThemedView
            key={plan.key}
            style={[styles.plan, { borderColor: plan.accent ? theme.premium : theme.border }]}
          >
            <Heading level={2} type="subtitle">
              {t(`marketing.pricing.${plan.key}Title`)}
            </Heading>
            <ThemedText type="smallBold" themeColor={plan.accent ? 'premium' : 'text'}>
              {t(`marketing.pricing.${plan.key}Price`)}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t(`marketing.pricing.${plan.key}Body`)}
            </ThemedText>
            {plan.features.map((n) => (
              <ThemedText key={n} type="small" themeColor="textSecondary">
                {`• ${t(`marketing.pricing.${plan.key}${n}`)}`}
              </ThemedText>
            ))}
          </ThemedView>
        ))}
      </View>

      <ThemedText type="small" themeColor="textSecondary">
        {t('marketing.pricing.note')}
      </ThemedText>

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
        <View style={styles.related}>
          {[
            ['/queue-management', 'marketing.common.otherQueue'],
            ['/appointment-booking', 'marketing.common.otherBooking'],
            ['/event-registration', 'marketing.common.otherEvent'],
          ].map(([path, labelKey]) => (
            <PublicLink key={path} href={lhref(path, locale)} label={t(labelKey)}>
              <ThemedText type="linkPrimary">{t(labelKey)}</ThemedText>
            </PublicLink>
          ))}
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
  plans: { gap: Spacing.two },
  plan: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.half,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  section: { gap: Spacing.two, marginTop: Spacing.three },
  related: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  faqItem: { gap: Spacing.half },
});
