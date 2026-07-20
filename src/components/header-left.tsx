import { Pressable, StyleSheet, View } from 'react-native';
import { router, usePathname } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

function homeForPath(pathname: string): string {
  if (pathname.startsWith('/(app)/owner') || pathname.startsWith('/owner')) return '/(app)/owner';
  if (pathname.startsWith('/(app)/operator') || pathname.startsWith('/operator')) return '/(app)/operator';
  return '/(app)/user';
}

export function HeaderLeft() {
  const pathname = usePathname();
  return (
    <View style={styles.row}>
      {router.canGoBack() && (
        <Pressable onPress={() => router.back()} hitSlop={8} style={styles.btn}>
          <ThemedText style={styles.backGlyph}>‹</ThemedText>
        </Pressable>
      )}
      <Pressable onPress={() => router.replace(homeForPath(pathname) as any)} hitSlop={8} style={styles.btn}>
        <ThemedText style={styles.homeGlyph}>⌂</ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, paddingRight: Spacing.two },
  btn: { padding: Spacing.one },
  backGlyph: { fontSize: 28, lineHeight: 30 },
  homeGlyph: { fontSize: 20, lineHeight: 24 },
});
