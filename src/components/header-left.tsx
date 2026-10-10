import { lhref } from '@/lib/i18n/href';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';

import { ArrivioLogo } from '@/components/arrivio-logo';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

function homeForPath(pathname: string): string {
  if (pathname.startsWith(`${lhref('')}/owner`) || pathname.startsWith('/owner')) return `${lhref('')}/owner`;
  if (pathname.startsWith(`${lhref('')}/operator`) || pathname.startsWith('/operator')) return `${lhref('')}/operator`;
  return lhref('/');
}

export function HeaderLeft() {
  const theme = useTheme();
  const pathname = usePathname();
  return (
    <View style={styles.row}>
      {router.canGoBack() && (
        <Pressable onPress={() => router.back()} hitSlop={8} style={styles.btn}>
          <ChevronLeft size={24} color={theme.text} />
        </Pressable>
      )}
      <Pressable onPress={() => router.replace(homeForPath(pathname) as any)} hitSlop={8} style={styles.btn}>
        <ArrivioLogo size={24} gradient />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  // Match the settings icon's right inset so the home mark is not flush left.
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, paddingLeft: Spacing.three, paddingRight: Spacing.two },
  btn: { padding: Spacing.one },
});
