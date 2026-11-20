import { useTranslation } from 'react-i18next';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Heading } from '@/components/heading';
import { PublicLink } from '@/components/public-link';
import { PublicShell } from '@/components/public/public-shell';
import { SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { lhref } from '@/lib/i18n/href';
import { LEGAL_CONTACT_EMAIL } from '@/lib/legal';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';

/** Public brand/entity page: trust, contact and a stable Organization anchor. */
export default function AboutScreen() {
  const { t } = useTranslation();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: '/about',
      name: t('marketing.about.seoTitle'),
      description: t('marketing.about.seoDescription'),
      brandOrganization: true,
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <PublicShell title={t('marketing.about.h1')} description={t('marketing.about.intro')}>
      <SeoHead meta={meta} />

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.about.whatTitle')}
        </Heading>
        <ThemedText type="small" themeColor="textSecondary">
          {t('marketing.about.whatBody')}
        </ThemedText>
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.about.whyTitle')}
        </Heading>
        <ThemedText type="small" themeColor="textSecondary">
          {t('marketing.about.whyBody')}
        </ThemedText>
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.about.whoTitle')}
        </Heading>
        {['who1', 'who2', 'who3', 'who4'].map((key) => (
          <ThemedText key={key} type="small" themeColor="textSecondary">
            {`• ${t(`marketing.about.${key}`)}`}
          </ThemedText>
        ))}
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.about.howTitle')}
        </Heading>
        {['how1', 'how2', 'how3'].map((key) => (
          <ThemedText key={key} type="small" themeColor="textSecondary">
            {`• ${t(`marketing.about.${key}`)}`}
          </ThemedText>
        ))}
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.about.contactTitle')}
        </Heading>
        <ThemedText type="small" themeColor="textSecondary">
          {t('marketing.about.contactBody')}
        </ThemedText>
        <ThemedText type="smallBold">{LEGAL_CONTACT_EMAIL}</ThemedText>
      </View>

      <View style={styles.actions}>
        <Button
          title={t('marketing.about.cta')}
          href={lhref('/owner/register', locale) as never}
        />
        <Button
          title={t('marketing.about.ctaSecondary')}
          variant="secondary"
          href={lhref('/pricing', locale) as never}
        />
      </View>

      <View style={styles.related}>
        {[
          ['/solutions', 'marketing.nav.solutions'],
          ['/features', 'marketing.nav.features'],
          ['/how-it-works', 'marketing.nav.howItWorks'],
        ].map(([path, key]) => (
          <PublicLink key={path} href={lhref(path, locale)} label={t(key)}>
            <ThemedText type="linkPrimary">{t(key)}</ThemedText>
          </PublicLink>
        ))}
      </View>
    </PublicShell>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.two, marginTop: Spacing.three },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginTop: Spacing.three },
  related: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, marginTop: Spacing.three },
});
