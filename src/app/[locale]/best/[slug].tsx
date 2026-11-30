import { Redirect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ExternalLink } from '@/components/external-link';
import { Heading } from '@/components/heading';
import { PublicLink } from '@/components/public-link';
import { PublicShell } from '@/components/public/public-shell';
import { SeoHead } from '@/components/seo-head';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { lhref } from '@/lib/i18n/href';
import {
  BEST_ARTICLES,
  bestArticle,
  bestKey,
  bestLink,
  bestShape,
  bestUpdated,
  orderedKeys,
} from '@/lib/marketing/best';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';

export function generateStaticParams({ params }: { params: { locale: string } }) {
  return BEST_ARTICLES.map((article) => ({
    locale: params.locale,
    slug: article.slug,
  }));
}

export default function BestArticleScreen() {
  const { t } = useTranslation();
  const { slug = '', locale = 'en' } = useLocalSearchParams<{
    slug: string;
    locale: string;
  }>();
  const article = bestArticle(slug);
  const shape = bestShape(slug);
  const theme = useTheme();

  if (!article || !shape) {
    return <Redirect href={lhref('/best/', locale) as never} />;
  }

  const copy = (path: string, fallback: string) => t(bestKey(article.slug, path), { defaultValue: fallback });

  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: article.path,
      name: copy('title', shape.title),
      description: copy('description', shape.description),
      faq: orderedKeys(shape.faqs).map((index) => ({
        question: copy(`faqs.${index}.question`, shape.faqs[index].question),
        answer: copy(`faqs.${index}.answer`, shape.faqs[index].answer),
      })),
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <PublicShell
      title={copy('h1', shape.h1)}
      description={copy('intro', shape.intro)}
    >
      <SeoHead meta={meta} />

      <ThemedText type="small" themeColor="textSecondary">
        {t('best.updated', { date: bestUpdated(locale) })}
      </ThemedText>

      {orderedKeys(shape.sections).map((sectionIndex) => {
        const section = shape.sections[sectionIndex];
        const prefix = `sections.${sectionIndex}`;
        return (
          <View key={sectionIndex} style={styles.section}>
            <Heading level={2} type="subtitle">
              {copy(`${prefix}.heading`, section.heading)}
            </Heading>
            {orderedKeys(section.paragraphs).map((paragraphIndex) => (
              <ThemedText key={paragraphIndex} type="small">
                {copy(
                  `${prefix}.paragraphs.${paragraphIndex}`,
                  section.paragraphs?.[paragraphIndex] ?? '',
                )}
              </ThemedText>
            ))}
            {section.bullets ? (
              <View style={styles.bullets}>
                {orderedKeys(section.bullets).map((bulletIndex) => (
                  <ThemedText key={bulletIndex} type="small" themeColor="textSecondary">
                    {`• ${copy(`${prefix}.bullets.${bulletIndex}`, section.bullets?.[bulletIndex] ?? '')}`}
                  </ThemedText>
                ))}
              </View>
            ) : null}
            {section.table ? (
              <ThemedView style={[styles.table, { borderColor: theme.border }]}>
                <View style={styles.tableRow}>
                  {orderedKeys(section.table.headers).map((headerIndex) => (
                    <ThemedText
                      key={headerIndex}
                      type="smallBold"
                      style={[styles.tableCell, styles.tableHeader]}
                    >
                      {copy(`${prefix}.table.headers.${headerIndex}`, section.table?.headers[headerIndex] ?? '')}
                    </ThemedText>
                  ))}
                </View>
                {orderedKeys(section.table.rows).map((rowIndex) => (
                  <View key={rowIndex} style={[styles.tableRow, { borderColor: theme.border }]}>
                    {orderedKeys(section.table?.rows[rowIndex]).map((cellIndex) => {
                      const path = `${prefix}.table.rows.${rowIndex}.${cellIndex}`;
                      const label = copy(path, section.table?.rows[rowIndex][cellIndex] ?? '');
                      const href = bestLink(article.slug, path);
                      if (!href) {
                        return (
                          <ThemedText
                            key={cellIndex}
                            type="small"
                            themeColor={cellIndex === '0' ? undefined : 'textSecondary'}
                            style={styles.tableCell}
                          >
                            {label}
                          </ThemedText>
                        );
                      }
                      return (
                        <View key={cellIndex} style={styles.tableCell}>
                          {href.startsWith('/') ? (
                            <PublicLink href={lhref(href, locale)} label={label}>
                              <ThemedText type="link">{label}</ThemedText>
                            </PublicLink>
                          ) : (
                            <ExternalLink href={href as never}>
                              <ThemedText type="link">{label}</ThemedText>
                            </ExternalLink>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ))}
              </ThemedView>
            ) : null}
          </View>
        );
      })}

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          {t('best.index.commonQuestions')}
        </Heading>
        {orderedKeys(shape.faqs).map((index) => (
          <View key={index} style={styles.faq}>
            <ThemedText type="smallBold">
              {copy(`faqs.${index}.question`, shape.faqs[index].question)}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {copy(`faqs.${index}.answer`, shape.faqs[index].answer)}
            </ThemedText>
          </View>
        ))}
      </View>

      <View style={styles.actions}>
        <Button
          title={copy('cta', shape.cta)}
          href={lhref('/owner/register', locale) as never}
        />
        <PublicLink href={lhref('/best/', locale)} label={t('best.index.allGuides')}>
          <ThemedText type="linkPrimary">{t('best.index.allGuides')}</ThemedText>
        </PublicLink>
      </View>

      {shape.footnote ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.footnote}>
          {copy('footnote', shape.footnote)}
        </ThemedText>
      ) : null}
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
    width: '100%',
  },
  tableRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
  },
  tableCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
  },
  tableHeader: {
    backgroundColor: 'transparent',
  },
  faq: { gap: Spacing.half },
  actions: { gap: Spacing.two, marginTop: Spacing.three },
  footnote: { marginTop: Spacing.three, fontSize: 12, lineHeight: 18 },
});
