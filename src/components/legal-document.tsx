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
  LEGAL_ENTITY_ADDRESS,
  LEGAL_ENTITY_NAME,
  LEGAL_JURISDICTION,
  LEGAL_MIN_AGE,
  type LegalDocumentId,
} from '@/lib/legal';
import { LEGAL_DOC_META, legalSectionKey } from '@/lib/legal/documents';
import { lhref } from '@/lib/i18n/href';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';

function formattedDate(locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale || 'en', {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${LEGAL_EFFECTIVE_DATE}T00:00:00Z`));
  } catch {
    return LEGAL_EFFECTIVE_DATE;
  }
}

/**
 * One public legal document. The same component renders web and native, and the
 * static export prerenders every locale because the whole `[locale]` tree is
 * exported. Documents are indexable by default; an admin can turn a route off
 * through the existing search-indexing panel.
 */
export function LegalDocument({ id }: { id: LegalDocumentId }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const meta = LEGAL_DOC_META[id];
  const vars = {
    entity: LEGAL_ENTITY_NAME,
    email: LEGAL_CONTACT_EMAIL,
    jurisdiction: LEGAL_JURISDICTION,
    minAge: LEGAL_MIN_AGE,
  };
  const title = t(meta.titleKey);
  const summary = t(meta.summaryKey, vars);
  const seo = generateSeo({
    entity: {
      kind: 'static',
      path: meta.path,
      name: title,
      description: summary,
      englishOnly: true,
    },
    locale,
    availableLocales: availableLocales(),
  });
  const sections = Array.from({ length: meta.sectionCount }, (_, index) => ({
    heading: t(legalSectionKey(id, index + 1, 'heading')),
    body: t(legalSectionKey(id, index + 1, 'body'), vars),
  }));

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ headerTitle: () => null }} />
      <SeoHead meta={seo} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.hero}>
          <AttndioLogo size={56} gradient />
          <Heading level={1} type="title">
            {title}
          </Heading>
          <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
            {summary}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('legal.effective', { date: formattedDate(i18n.resolvedLanguage ?? locale) })}
          </ThemedText>
        </View>

        <ThemedView style={[styles.card, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">{t('legal.operatorTitle')}</ThemedText>
          <ThemedText type="small">
            {LEGAL_ENTITY_NAME}
            {LEGAL_ENTITY_ADDRESS ? `\n${LEGAL_ENTITY_ADDRESS}` : ''}
            {`\n${t('legal.governingLaw', { jurisdiction: LEGAL_JURISDICTION })}`}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('legal.contactLine', { email: LEGAL_CONTACT_EMAIL })}
          </ThemedText>
        </ThemedView>

        {sections.map((section, index) => (
          <View key={section.heading} style={styles.section}>
            <ThemedText type="subtitle" style={styles.sectionTitle}>
              {index + 1}. {section.heading}
            </ThemedText>
            <ThemedText style={styles.body}>{section.body}</ThemedText>
          </View>
        ))}

        <ThemedView style={[styles.card, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">{t('legal.otherDocuments')}</ThemedText>
          <View style={styles.links}>
            {LEGAL_DOCUMENTS.filter((doc) => doc !== id).map((doc) => {
              const other = LEGAL_DOC_META[doc];
              return (
                <PublicLink
                  key={doc}
                  href={lhref(other.path, locale)}
                  label={t(other.titleKey)}
                >
                  <ThemedText type="linkPrimary">{t(other.titleKey)}</ThemedText>
                </PublicLink>
              );
            })}
            <PublicLink href={lhref('/legal/', locale)} label={t('legal.title')}>
              <ThemedText type="linkPrimary">{t('legal.allDocuments')}</ThemedText>
            </PublicLink>
          </View>
        </ThemedView>

        <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
          {t('legal.authoritativeNote')}
        </ThemedText>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  hero: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.three },
  center: { textAlign: 'center' },
  card: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  section: { gap: Spacing.one },
  sectionTitle: { fontSize: 22, lineHeight: 30 },
  body: { lineHeight: 26 },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
});
