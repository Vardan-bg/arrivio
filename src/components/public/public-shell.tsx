import { ScrollView, StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ArrivioLogo } from '@/components/arrivio-logo';
import { HeaderLocaleAuth } from '@/components/header-locale-auth';
import { PublicLink } from '@/components/public-link';
import { Spacing } from '@/constants/theme';

/**
 * Chrome shared by lightweight public pages: brand header with the language
 * dropdown + sign-in/user menu, and the page body. Heavier public screens use
 * the `[locale]` stack header instead.
 */
export function PublicShell({
  title,
  description,
  titleHref,
  children,
}: {
  title: string;
  description?: string | null;
  /** When set, the title is a real internal link (crawlable) on web. */
  titleHref?: string;
  children?: React.ReactNode;
}) {
  return (
    <ThemedView style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.header}>
        <View style={styles.brand}>
          <ArrivioLogo size={28} gradient />
          <ThemedText type="subtitle">Arrivio</ThemedText>
        </View>
        <HeaderLocaleAuth />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        {titleHref ? (
          <PublicLink href={titleHref} label={title}>
            <ThemedText type="title">{title}</ThemedText>
          </PublicLink>
        ) : (
          <ThemedText type="title">{title}</ThemedText>
        )}
        {description ? <ThemedText>{description}</ThemedText> : null}
        {children}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingTop: Spacing.six },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  body: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.six, gap: Spacing.three },
});
