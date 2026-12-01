import { lhref } from '@/lib/i18n/href';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';

import { AttndioLogo } from '@/components/attndio-logo';
import { Button } from '@/components/button';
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

const CONSUMER_KEYS = ['reminders', 'freedSlots', 'autoApply', 'accountWide'] as const;
const OWNER_KEYS = [
  'unlimitedQueues',
  'analytics',
  'attendanceOutcomes',
  'feedback',
  'invitations',
  'webhooks',
  'embed',
  'rates',
  'team',
  'priority',
] as const;

// One indexable page per plan (path-based, not `?kind=`).
export function generateStaticParams({ params }: { params: { locale: string } }) {
  return (['consumer', 'owner'] as const).map((kind) => ({ locale: params.locale, kind }));
}

/**
 * What each subscription includes. Public + indexable; reached from the hub
 * (`/features`), the attnd.io mark on any premium button/label, and the
 * subscription page.
 */
export default function FeaturesKindScreen() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const { kind, locale = 'en' } = useLocalSearchParams<{ kind: string; locale: string }>();
  const k: 'consumer' | 'owner' = kind === 'owner' ? 'owner' : 'consumer';
  const other: 'consumer' | 'owner' = k === 'consumer' ? 'owner' : 'consumer';
  const keys = k === 'consumer' ? CONSUMER_KEYS : OWNER_KEYS;
  const planTitle = t(`features.${k}.title`);
  const planHubTitle = t('features.title');
  const planH1 = i18n.getResource(locale, 'translation', `features.${k}.h1`)
    ? t(`features.${k}.h1`)
    : `${planTitle} — ${planHubTitle}`;
  const planSeoTitle = i18n.getResource(locale, 'translation', `features.${k}.seoTitle`)
    ? t(`features.${k}.seoTitle`)
    : `${planTitle} — ${planHubTitle}`;
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: `/features/${k}`,
      name: planSeoTitle,
      description: t(`features.${k}.seoDescription`),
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
            {planH1}
          </Heading>
          <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
            {t(`features.${k}.intro`)}
          </ThemedText>
        </View>

        <ThemedView style={[styles.card, { borderColor: theme.premium }]}>
          <View style={styles.cardHeader}>
            <AttndioLogo size={20} color={theme.premium} />
            <Heading level={2} type="subtitle" themeColor="premium">
              {t('features.title')}
            </Heading>
          </View>
          {keys.map((key) => (
            <View key={key} style={styles.item}>
              <Heading level={3} type="smallBold">
                {t(`features.${k}.${key}.title`)}
              </Heading>
              <ThemedText type="small" themeColor="textSecondary">
                {t(`features.${k}.${key}.desc`)}
              </ThemedText>
            </View>
          ))}
        </ThemedView>

        <Button
          title={t('features.cta')}
          href={`${lhref('', locale)}/account/subscription?kind=${k}`}
        />

        <View style={styles.related}>
          <PublicLink href={lhref('/features', locale)} label={t('features.title')}>
            <ThemedText type="linkPrimary">{t('features.title')}</ThemedText>
          </PublicLink>
          <PublicLink
            href={`${lhref('/features/', locale)}${other}`}
            label={t(`features.${other}.title`)}
          >
            <ThemedText type="linkPrimary">{t(`features.${other}.title`)}</ThemedText>
          </PublicLink>
        </View>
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
  item: { gap: Spacing.half },
  related: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
    justifyContent: 'center',
  },
});
