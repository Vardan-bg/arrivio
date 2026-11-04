import { signInHref } from '@/lib/auth-redirect';
import { StyleSheet, View } from 'react-native';
import { usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { LocaleMenu } from '@/components/locale-menu';
import { HeaderRight } from '@/components/header-right';
import { ThemedText } from '@/components/themed-text';
import { PublicLink } from '@/components/public-link';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';

/**
 * Top-right cluster shared by the public and app headers: language dropdown
 * followed by the user menu (signed in) or a Sign in button (anonymous).
 */
export function HeaderLocaleAuth() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const pathname = usePathname();
  return (
    <View testID="header-locale-auth" style={styles.row}>
      <LocaleMenu />
      {user ? (
        <HeaderRight />
      ) : (
        <PublicLink href={signInHref(pathname)} label={t('auth.signIn')}>
          <View style={styles.signIn}>
            <ThemedText testID="header-sign-in" type="linkPrimary" numberOfLines={1}>
              {t('auth.signIn')}
            </ThemedText>
          </View>
        </PublicLink>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  signIn: { paddingHorizontal: 6, paddingVertical: 4 },
});
