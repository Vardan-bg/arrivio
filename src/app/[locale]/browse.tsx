import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { EntityCover } from '@/components/entity-cover';
import { RecordGrid } from '@/components/record-grid';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { PublicLink } from '@/components/public-link';
import { PublicShell } from '@/components/public/public-shell';
import { SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { generateSeo } from '@/lib/seo/generator';
import { availableLocales } from '@/lib/seo/available-locales';
import { lhref } from '@/lib/i18n/href';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';

/** Static public browse index (category overview). */
export default function PublicBrowse() {
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const { t } = useTranslation();
  const theme = useTheme();
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: '/browse',
      name: t('browse.seoTitle'),
      description: t('browse.seoDescription'),
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <>
      <SeoHead meta={meta} />
      <PublicShell title={t('browse.title')} description={t('browse.categoriesHint')}>
        <RecordGrid view="grid" minItemWidth={260}>
          {QUEUE_CATEGORIES.map((category) => (
            <PublicLink
              key={category.value}
              href={`${lhref('/browse/', locale)}${category.value}`}
              label={t(category.labelKey)}
            >
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <EntityCover category={category.value} size="sm" style={styles.cover} />
                <View style={styles.label}>
                  <ThemedText type="smallBold">{t(category.labelKey)}</ThemedText>
                </View>
                <ChevronRight size={18} color={theme.textSecondary} />
              </ThemedView>
            </PublicLink>
          ))}
        </RecordGrid>
      </PublicShell>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  cover: { width: 52, height: 52, borderRadius: 14 },
  label: { flex: 1 },
});
