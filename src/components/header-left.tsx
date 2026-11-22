import { isTabRoot } from '@/lib/app-tabs';
import { lhref } from '@/lib/i18n/href';
import { roleForPath } from '@/lib/role-dashboards';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { ChevronLeft } from '@/components/icons';

import { AttndioLogo } from '@/components/attndio-logo';
import { ThemedText } from '@/components/themed-text';
import { PublicLink } from '@/components/public-link';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

function homeForPath(pathname: string, locale?: string): string {
  const role = roleForPath(pathname);
  if (role === 'owner') return `${lhref('', locale)}/owner`;
  if (role === 'operator') return `${lhref('', locale)}/operator`;
  return lhref('/', locale);
}

/**
 * The header logo is a real link on web: on every public (indexable) page it
 * points at the locale home, which search crawlers need to see as an `<a href>`
 * rather than a JS-only button. `replace` keeps the old behavior — going home
 * must not stack history.
 */
export function HeaderLeft() {
  const theme = useTheme();
  const pathname = usePathname();
  // URL locale from the path itself: the href is baked into prerendered HTML
  // during the static export, where `lhref`'s client mirror is not usable.
  const locale = pathname.split('/')[1] || undefined;
  return (
    <View style={styles.row}>
      {router.canGoBack() && !isTabRoot(pathname) && (
        <Pressable onPress={() => router.back()} hitSlop={8} style={styles.btn}>
          <ChevronLeft size={24} color={theme.text} />
        </Pressable>
      )}
      <PublicLink href={homeForPath(pathname, locale)} label="attnd.io" replace>
        <View testID="header-brand" style={[styles.btn, styles.brand]}>
          <AttndioLogo size={24} gradient id="attndio-logo" />
          <ThemedText testID="header-wordmark" style={styles.wordmark}>
            attnd.io
          </ThemedText>
        </View>
      </PublicLink>
    </View>
  );
}

const styles = StyleSheet.create({
  // Left inset is applied by the header container so it stays put when the
  // location chip sits to the left of the mark.
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, paddingRight: Spacing.two },
  brand: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  wordmark: { fontSize: 18, fontWeight: '700', letterSpacing: -0.5 },
  btn: { padding: Spacing.one },
});
