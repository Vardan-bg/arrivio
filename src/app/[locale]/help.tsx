import { useTranslation } from 'react-i18next';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Heading } from '@/components/heading';
import { PublicLink } from '@/components/public-link';
import { PublicShell } from '@/components/public/public-shell';
import { SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { lhref } from '@/lib/i18n/href';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';

const FAQ_ITEMS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

const START_LINKS = [
  ['/how-it-works', 'marketing.nav.howItWorks'],
  ['/pricing', 'marketing.nav.pricing'],
  ['/solutions', 'marketing.nav.solutions'],
  ['/queue-management', 'marketing.common.otherQueue'],
] as const;

const FLOW_LINKS = [
  ['/appointment-booking', 'marketing.common.otherBooking'],
  ['/event-registration', 'marketing.common.otherEvent'],
  ['/solutions/healthcare', 'marketing.solutions.healthcare.label'],
  ['/solutions/restaurants', 'marketing.solutions.restaurants.label'],
] as const;

const ACCOUNT_LINKS = [
  ['/features', 'marketing.nav.features'],
  ['/legal/subscriptions', 'legal.docs.subscriptions.title'],
  ['/legal/account-deletion', 'legal.docs.account-deletion.title'],
  ['/legal', 'legal.title'],
] as const;

/** Public help hub: crawlable guides + a visible FAQ that matches FAQPage JSON-LD. */
export default function HelpScreen() {
  const { t } = useTranslation();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const faq = FAQ_ITEMS.map((n) => ({
    question: t(`marketing.help.faq${n}q`),
    answer: t(`marketing.help.faq${n}a`),
  }));
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: '/help',
      name: t('marketing.help.seoTitle'),
      description: t('marketing.help.seoDescription'),
      faq,
    },
    locale,
    availableLocales: availableLocales(),
  });

  const links = (items: readonly (readonly [string, string])[]) => (
    <View style={styles.links}>
      {items.map(([path, key]) => (
        <PublicLink key={path} href={lhref(path, locale)} label={t(key)}>
          <ThemedText type="linkPrimary">{t(key)}</ThemedText>
        </PublicLink>
      ))}
    </View>
  );

  return (
    <PublicShell title={t('marketing.help.h1')} description={t('marketing.help.intro')}>
      <SeoHead meta={meta} />

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.help.startTitle')}
        </Heading>
        {links(START_LINKS)}
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.help.queueTitle')}
        </Heading>
        {links(FLOW_LINKS)}
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.help.eventsTitle')}
        </Heading>
        {links([
          ['/event-registration', 'marketing.common.otherEvent'],
          ['/how-it-works', 'marketing.nav.howItWorks'],
          ['/solutions/government', 'marketing.solutions.government.label'],
          ['/solutions/retail', 'marketing.solutions.retail.label'],
        ])}
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.help.accountTitle')}
        </Heading>
        {links(ACCOUNT_LINKS)}
      </View>

      {locale === 'en' ? (
        <View style={styles.section}>
          <Heading level={2} type="subtitle">
            2027 buyer’s guides
          </Heading>
          <ThemedText type="small" themeColor="textSecondary">
            Practical comparisons for queue, booking and event software in 2027.
          </ThemedText>
          <View style={styles.links}>
            <PublicLink href={lhref('/best/', locale)} label="All 2027 guides">
              <ThemedText type="linkPrimary">All 2027 guides</ThemedText>
            </PublicLink>
            <PublicLink
              href={lhref('/best/queue-management-2027', locale)}
              label="Best queue management apps 2027"
            >
              <ThemedText type="linkPrimary">Queue management</ThemedText>
            </PublicLink>
            <PublicLink
              href={lhref('/best/appointment-booking-2027', locale)}
              label="Best appointment booking apps 2027"
            >
              <ThemedText type="linkPrimary">Appointment booking</ThemedText>
            </PublicLink>
            <PublicLink
              href={lhref('/best/event-registration-2027', locale)}
              label="Best event registration tools 2027"
            >
              <ThemedText type="linkPrimary">Event registration</ThemedText>
            </PublicLink>
          </View>
        </View>
      ) : null}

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
  section: { gap: Spacing.two, marginTop: Spacing.three },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  faqItem: { gap: Spacing.half },
});
