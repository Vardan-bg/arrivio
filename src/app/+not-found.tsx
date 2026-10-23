import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { NoIndexHead } from '@/components/no-index-head';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';

/** Unknown routes must never inherit the public home page's SEO metadata. */
export default function NotFoundScreen() {
  return (
    <>
      <NoIndexHead />
      <ThemedView style={styles.container}>
        <View style={styles.center}>
          <ThemedText type="title">404</ThemedText>
          <ThemedText themeColor="textSecondary">Page not found</ThemedText>
          <Link href="/en" style={styles.link}>
            <ThemedText type="linkPrimary">attnd.io</ThemedText>
          </Link>
        </View>
      </ThemedView>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.two },
  link: { marginTop: Spacing.two },
});
