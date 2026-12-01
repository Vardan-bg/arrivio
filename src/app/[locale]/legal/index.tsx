import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useLocalSearchParams } from 'expo-router';

import { AttndioLogo } from '@/components/attndio-logo';
import { Heading } from '@/components/heading';
import { PublicLink } from '@/components/public-link';
import { SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  LEGAL_CONTACT_EMAIL,
  LEGAL_DOCUMENTS,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_ENTITY_NAME,
  LEGAL_JURISDICTION,
  LEGAL_MIN_AGE,
} from '@/lib/legal';
import { LEGAL_DOC_META } from '@/lib/legal/documents';
import { lhref } from '@/lib/i18n/href';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';

export default function LegalHubScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const vars = {
    entity: LEGAL_ENTITY_NAME,
    email: LEGAL_CONTACT_EMAIL,
    jurisdiction: LEGAL_JURISDICTION,
    minAge: LEGAL_MIN_AGE,
  };
  const title = t('legal.title');
  const summary = t('legal.summary', vars);
  const seo = generateSeo({
    entity: {
      kind: 'static',
      path: '/legal/',
      name: title,
      description: summary,
      englishOnly: true,
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title }} />
      <SeoHead meta={seo} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.hero}>
          <AttndioLogo size={64} gradient />
          <Heading level={1} type="title">
            {title}
          </Heading>
          <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
            {summary}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('legal.effective', { date: LEGAL_EFFECTIVE_DATE })}
          </ThemedText>
        </View>

        {LEGAL_DOCUMENTS.map((id) => {
          const meta = LEGAL_DOC_META[id];
          return (
            <PublicLink key={id} href={lhref(meta.path, locale)} label={t(meta.titleKey)}>
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">{t(meta.titleKey)}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t(meta.summaryKey, vars)}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('legal.openDocument')}
                </ThemedText>
              </ThemedView>
            </PublicLink>
          );
        })}

        <ThemedView style={[styles.card, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">{t('legal.operatorTitle')}</ThemedText>
          <ThemedText type="small">{LEGAL_ENTITY_NAME}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('legal.contactLine', { email: LEGAL_CONTACT_EMAIL })}
          </ThemedText>
        </ThemedView>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  hero: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.three },
  center: { textAlign: 'center' },
  card: { borderWidth: 1, borderRadius: Spacing.three, padding: Spacing.three, gap: Spacing.one },
});
