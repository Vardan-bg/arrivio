import { lhref } from '@/lib/i18n/href';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { LocaleMenu } from '@/components/locale-menu';
import { HeaderRight } from '@/components/header-right';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';

/**
 * Top-right cluster shared by the public and app headers: language dropdown
 * followed by the user menu (signed in) or a Sign in button (anonymous).
 */
export function HeaderLocaleAuth() {
  const { user } = useAuth();
  return (
    <View style={styles.row}>
      <LocaleMenu />
      {user ? (
        <HeaderRight />
      ) : (
        <Pressable
          onPress={() => router.push(lhref('/sign-in') as never)}
          style={styles.signIn}
          accessibilityRole="button"
        >
          <ThemedText type="linkPrimary">Sign in</ThemedText>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  signIn: { paddingHorizontal: 6, paddingVertical: 4 },
});
