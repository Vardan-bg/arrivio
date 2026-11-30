import { Redirect, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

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
import { BEST_ARTICLES, bestArticle } from '@/lib/marketing/best';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';

export function generateStaticParams({ params }: { params: { locale: string } }) {
  return BEST_ARTICLES.map((article) => ({
    locale: params.locale,
    slug: article.slug,
  }));
}

export default function BestArticleScreen() {
  const { slug = '', locale = 'en' } = useLocalSearchParams<{
    slug: string;
    locale: string;
  }>();
  const article = bestArticle(slug);
  const theme = useTheme();

  if (!article) {
    return <Redirect href={lhref('/best/', locale) as never} />;
  }

  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: article.path,
      name: article.title,
      description: article.description,
      faq: article.faqs,
      englishOnly: true,
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <PublicShell title={article.h1} description={article.intro}>
      <SeoHead meta={meta} />

      <ThemedText type="small" themeColor="textSecondary">
        Updated {article.updated}
      </ThemedText>

      {article.sections.map((section) => (
        <View key={section.heading} style={styles.section}>
          <Heading level={2} type="subtitle">
            {section.heading}
          </Heading>
          {section.paragraphs?.map((paragraph) => (
            <ThemedText key={paragraph} type="small">
              {paragraph}
            </ThemedText>
          ))}
          {section.bullets?.length ? (
            <View style={styles.bullets}>
              {section.bullets.map((bullet) => (
                <ThemedText key={bullet} type="small" themeColor="textSecondary">
                  {`• ${bullet}`}
                </ThemedText>
              ))}
            </View>
          ) : null}
          {section.table ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <ThemedView style={[styles.table, { borderColor: theme.border }]}>
                <View style={styles.tableRow}>
                  {section.table.headers.map((header) => (
                    <ThemedText
                      key={header}
                      type="smallBold"
                      style={[styles.tableCell, styles.tableHeader]}
                    >
                      {header}
                    </ThemedText>
                  ))}
                </View>
                {section.table.rows.map((row) => (
                  <View
                    key={row.join('|')}
                    style={[styles.tableRow, { borderColor: theme.border }]}
                  >
                    {row.map((cell, index) => (
                      <ThemedText
                        key={`${row[0]}-${index}`}
                        type="small"
                        themeColor={index === 0 ? undefined : 'textSecondary'}
                        style={styles.tableCell}
                      >
                        {cell}
                      </ThemedText>
                    ))}
                  </View>
                ))}
              </ThemedView>
            </ScrollView>
          ) : null}
        </View>
      ))}

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          Common questions
        </Heading>
        {article.faqs.map((faq) => (
          <View key={faq.question} style={styles.faq}>
            <ThemedText type="smallBold">{faq.question}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {faq.answer}
            </ThemedText>
          </View>
        ))}
      </View>

      <View style={styles.actions}>
        <Button title={article.cta} href={lhref('/owner/register', locale) as never} />
        <PublicLink href={lhref('/best/', locale)} label="All 2027 guides">
          <ThemedText type="linkPrimary">All 2027 guides</ThemedText>
        </PublicLink>
      </View>
    </PublicShell>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.two, marginTop: Spacing.three },
  bullets: { gap: Spacing.one },
  table: {
    borderWidth: 1,
    borderRadius: Spacing.two,
    overflow: 'hidden',
    minWidth: 760,
  },
  tableRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
  },
  tableCell: {
    flex: 1,
    minWidth: 145,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
  },
  tableHeader: {
    backgroundColor: 'transparent',
  },
  faq: { gap: Spacing.half },
  actions: { gap: Spacing.two, marginTop: Spacing.three },
});
