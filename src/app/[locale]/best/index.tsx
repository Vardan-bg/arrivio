import { useLocalSearchParams } from 'expo-router';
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
import { BEST_ARTICLES } from '@/lib/marketing/best';
import { availableLocales } from '@/lib/seo/available-locales';
import { generateSeo } from '@/lib/seo/generator';

export default function BestIndexScreen() {
  const { locale = 'en' } = useLocalSearchParams<{ locale: string }>();
  const theme = useTheme();
  const meta = generateSeo({
    entity: {
      kind: 'static',
      path: '/best/',
      name: 'Best of 2027: queue, booking and event software',
      description:
        'Practical 2027 buyer’s guides for queue management, appointment booking, event registration and alternatives to Waitwhile and Qminder.',
      englishOnly: true,
    },
    locale,
    availableLocales: availableLocales(),
  });

  return (
    <PublicShell
      title="Best of 2027"
      description="Independent, practical guides for choosing queue, booking and event software in 2027."
    >
      <SeoHead meta={meta} />

      <View style={styles.intro}>
        <ThemedText type="small" themeColor="textSecondary">
          Updated 30 November 2026. These guides are written for small and mid-size teams. We
          explain the trade-offs instead of pretending one product fits every operation.
        </ThemedText>
      </View>

      <View style={styles.list}>
        {BEST_ARTICLES.map((article) => (
          <ThemedView key={article.slug} style={[styles.card, { borderColor: theme.border }]}>
            <ThemedText type="smallBold" themeColor="link">
              {article.updated}
            </ThemedText>
            <ThemedText type="subtitle">{article.h1}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {article.description}
            </ThemedText>
            <PublicLink
              href={lhref(article.path, locale)}
              label={article.h1}
            >
              <ThemedText type="linkPrimary">Read the guide</ThemedText>
            </PublicLink>
          </ThemedView>
        ))}
      </View>

      <View style={styles.section}>
        <Heading level={2} type="subtitle">
          How to use these guides
        </Heading>
        <ThemedText type="small" themeColor="textSecondary">
          Start with the flow that causes the most waiting. If customers walk in, read the queue
          guide. If they book a service, read the booking guide. If they register for a date, read
          the event guide. If you already use Waitwhile or Qminder, start with the alternatives
          guide and run a small pilot before switching.
        </ThemedText>
        <PublicLink href={lhref('/help', locale)} label="Help and guides">
          <ThemedText type="linkPrimary">Help and guides</ThemedText>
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
