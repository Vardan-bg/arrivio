import { useTranslation } from 'react-i18next';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Heading } from '@/components/heading';
import { PublicLink } from '@/components/public-link';
import { PublicShell } from '@/components/public/public-shell';
import { QRCodeDisplay } from '@/components/qr-code';
import { SeoHead } from '@/components/seo-head';
import { StoreBadges } from '@/components/store-badges';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { lhref } from '@/lib/i18n/href';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';
import { localizedUrl } from '@/lib/seo/site';

/** Android download page; the QR points at this stable page, not a store URL. */
export default function DownloadScreen() {
  const { t } = useTranslation();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const theme = useTheme();
  const features = [1, 2, 3, 4].map((n) => t(`marketing.download.feature${n}`));
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: '/download',
      name: t('marketing.download.seoTitle'),
      description: t('marketing.download.seoDescription'),
      softwareApplication: { features },
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <PublicShell
      title={t('marketing.download.h1')}
      description={t('marketing.download.intro')}
    >
      <SeoHead meta={meta} />

      <View style={styles.download}>
        <StoreBadges />
        <ThemedText type="small" themeColor="textSecondary">
          {t('marketing.download.ios')}
        </ThemedText>
        <ThemedView style={[styles.qr, { borderColor: theme.border }]}>
          <QRCodeDisplay data={localizedUrl(locale, '/download')} size={180} />
          <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
            {t('marketing.download.scan')}
          </ThemedText>
        </ThemedView>
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.download.featuresTitle')}
        </Heading>
        {features.map((feature) => (
          <ThemedText key={feature} type="small" themeColor="textSecondary">
            {`• ${feature}`}
          </ThemedText>
        ))}
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('marketing.download.installTitle')}
        </Heading>
        {[1, 2, 3].map((n) => (
          <ThemedText key={n} type="small" themeColor="textSecondary">
            {`${n}. ${t(`marketing.download.install${n}`)}`}
          </ThemedText>
        ))}
      </View>

      <ThemedText type="small" themeColor="textSecondary">
        {t('marketing.download.note')}
      </ThemedText>

      <View style={styles.links}>
        <PublicLink href={lhref('/help', locale)} label={t('marketing.nav.help')}>
          <ThemedText type="linkPrimary">{t('marketing.download.help')}</ThemedText>
        </PublicLink>
        <PublicLink href={lhref('/pricing', locale)} label={t('marketing.nav.pricing')}>
          <ThemedText type="linkPrimary">{t('marketing.nav.pricing')}</ThemedText>
        </PublicLink>
      </View>
    </PublicShell>
  );
}

const styles = StyleSheet.create({
  download: { alignItems: 'center', gap: Spacing.two, marginTop: Spacing.three },
  qr: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    alignItems: 'center',
    gap: Spacing.two,
  },
  center: { textAlign: 'center' },
  section: { gap: Spacing.two, marginTop: Spacing.three },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, marginTop: Spacing.three },
});
