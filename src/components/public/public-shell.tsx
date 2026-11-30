import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, usePathname } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Heading } from '@/components/heading';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AttndioLogo } from '@/components/attndio-logo';
import { HeaderLocaleAuth } from '@/components/header-locale-auth';
import { PublicNav } from '@/components/public/public-nav';
import { LegalFooter } from '@/components/legal-footer';
import { PublicLink } from '@/components/public-link';
import { Spacing, contentColumn, MaxWideWidth } from '@/constants/theme';
import { lhref } from '@/lib/i18n/href';

/**
 * Chrome shared by lightweight public pages: brand header with the language
 * dropdown + sign-in/user menu, and the page body. Heavier public screens use
 * the `[locale]` stack header instead.
 */
export function PublicShell({
  title,
  description,
  titleHref,
  hideTitle = false,
  contentMaxWidth = MaxWideWidth,
  stackHeader = false,
  children,
}: {
  title: string;
  description?: string | null;
  /** When set, the title is a real internal link (crawlable) on web. */
  titleHref?: string;
  /** A shared event renderer supplies its own accessible heading. */
  hideTitle?: boolean;
  /** Content cap including the shell's horizontal padding. */
  contentMaxWidth?: number;
  /** Use the standard locale stack header on public screens that share app navigation. */
  stackHeader?: boolean;
  children?: React.ReactNode;
}) {
  // URL locale from the path itself: taken from params it would be reliable
  // only at runtime, while these hrefs are baked into prerendered HTML during
  // the static export (`lhref`'s client mirror would pin /en there).
  const pathname = usePathname();
  const locale = pathname.split('/')[1] || undefined;
  return (
    <ThemedView style={styles.root}>
      {!stackHeader ? (
        <>
          <Stack.Screen options={{ headerShown: false }} />
          {/* Own top inset only: the custom bar stands in for the native stack
              header, so the page body must not add another top inset. */}
          <SafeAreaView edges={['top']} style={styles.headerSafe}>
            <View style={styles.header}>
              {/* Brand → home is a real <a href> on web: a crawlable internal link
              from every public page back to the index. */}
              <PublicLink href={lhref('/', locale)} label="attnd.io">
                <View style={styles.brand}>
                  <AttndioLogo size={28} gradient id="attndio-logo" />
                  <ThemedText type="subtitle">attnd.io</ThemedText>
                </View>
              </PublicLink>
              <HeaderLocaleAuth />
            </View>
          </SafeAreaView>
        </>
      ) : null}
      {/* Guest-only product/marketing nav. Rendered for both header variants:
          stack-header public pages (news) and custom-header pages (pricing,
          help, browse, queue/event detail). Home keeps its own row. */}
      <PublicNav />
      <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.content}>
        <ScrollView contentContainerStyle={[styles.body, { maxWidth: contentMaxWidth }]}>
          {!hideTitle &&
            (titleHref ? (
              <PublicLink href={titleHref} label={title}>
                <Heading level={1} type="title">
                  {title}
                </Heading>
              </PublicLink>
            ) : (
              <Heading level={1} type="title">
                {title}
              </Heading>
            ))}
          {!hideTitle && description ? <ThemedText>{description}</ThemedText> : null}
          {children}
          <LegalFooter locale={locale} />
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1 },
  headerSafe: { flexGrow: 0 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // Match the native/web stack-header height so the chrome does not jump
    // between stack-header and custom-header public pages.
    minHeight: Platform.select({ web: 64, ios: 44, default: 56 }),
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  body: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
    ...contentColumn(MaxWideWidth),
  },
});
