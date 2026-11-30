import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Heading } from '@/components/heading';
import { PublicLink } from '@/components/public-link';
import { PublicShell } from '@/components/public/public-shell';
import { SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { lhref } from '@/lib/i18n/href';
import { BEST_ARTICLES, bestKey, bestShape, bestUpdated } from '@/lib/marketing/best';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';

export default function BestIndexScreen() {
  const { t } = useTranslation();
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const theme = useTheme();
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: '/best/',
      name: t('best.index.seoTitle'),
      description: t('best.index.seoDescription'),
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <PublicShell title={t('best.index.title')} description={t('best.index.description')}>
      <SeoHead meta={meta} />

      <View style={styles.intro}>
        <ThemedText type="small" themeColor="textSecondary">
          {t('best.updated', { date: bestUpdated(locale) })}. {t('best.index.intro')}
        </ThemedText>
      </View>

      <View style={styles.list}>
        {BEST_ARTICLES.map((article) => {
          const shape = bestShape(article.slug);
          if (!shape) return null;
          const copy = (path: string, fallback: string) =>
            t(bestKey(article.slug, path), { defaultValue: fallback });
          return (
            <ThemedView key={article.slug} style={[styles.card, { borderColor: theme.border }]}>
              <ThemedText type="smallBold" themeColor="link">
                {t('best.updated', { date: bestUpdated(locale) })}
              </ThemedText>
              <ThemedText type="subtitle">{copy('h1', shape.h1)}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {copy('description', shape.description)}
              </ThemedText>
              <PublicLink href={lhref(article.path, locale)} label={copy('h1', shape.h1)}>
                <ThemedText type="linkPrimary">{t('best.index.readGuide')}</ThemedText>
              </PublicLink>
            </ThemedView>
          );
        })}
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('best.index.howToTitle')}
        </Heading>
        <ThemedText type="small" themeColor="textSecondary">
          {t('best.index.howToBody')}
        </ThemedText>
        <PublicLink href={lhref('/help', locale)} label={t('best.index.helpLink')}>
          <ThemedText type="linkPrimary">{t('best.index.helpLink')}</ThemedText>
        </PublicLink>
      </View>
    </PublicShell>
  );
}

const styles = StyleSheet.create({
  intro: { gap: Spacing.two },
  list: { gap: Spacing.three },
  card: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  section: { gap: Spacing.two, marginTop: Spacing.three },
});
