import { Pressable, StyleSheet, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { ChevronLeft, House } from 'lucide-react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

function homeForPath(pathname: string): string {
  if (pathname.startsWith('/(app)/owner') || pathname.startsWith('/owner')) return '/(app)/owner';
  if (pathname.startsWith('/(app)/operator') || pathname.startsWith('/operator')) return '/(app)/operator';
  return '/(app)/user';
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
        <House size={19} color={theme.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, paddingRight: Spacing.two },
  btn: { padding: Spacing.one },
});
