import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { router, usePathname } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth, type UserRole } from '@/contexts/auth';

const DASHBOARDS: Record<UserRole, string> = {
  owner: '/(app)/owner',
  user: '/(app)/user',
  operator: '/(app)/operator',
  monitor: '/(app)/user',
};

export function HeaderRight() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { availableRoles, switchView, signOut, activeView } = useAuth();
  const [showSwitcher, setShowSwitcher] = useState(false);
  const pathname = usePathname();

  const switchableRoles = availableRoles.filter((r) => r !== 'operator');

  /** Determine sign-out destination from current URL (not activeView) */
  function signOutDest(): string | undefined {
    const isOwnerRoute = pathname.startsWith('/(app)/owner') || pathname.startsWith('/owner');
    if (isOwnerRoute) return '/(auth)/owner/sign-in';
    // operator or user sub-routes → user sign-in
    return '/(auth)/sign-in';
  }

  function handleSwitch(r: UserRole) {
    switchView(r);
    setShowSwitcher(false);
    router.replace(DASHBOARDS[r] as any);
  }

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two, position: 'relative', paddingRight: Spacing.three }}>
      <Pressable onPress={() => setShowSwitcher(!showSwitcher)}>
        <ThemedText style={styles.roleText}>{t(`role.${activeView}`)} ▽</ThemedText>
      </Pressable>
      <Pressable onPress={() => signOut(signOutDest())}>
        <ThemedText style={{ color: 'red' }}>{t('auth.signOut')}</ThemedText>
      </Pressable>
      {showSwitcher && switchableRoles.length > 1 && (
        <View
          style={{
            position: 'absolute', top: 28, right: 0, backgroundColor: theme.backgroundSelected,
            borderRadius: 8, padding: Spacing.one, zIndex: 100, minWidth: 120,
          }}
        >
          {switchableRoles.map((r) => (
            <Pressable
              key={r}
              style={{ paddingVertical: Spacing.one, paddingHorizontal: Spacing.two }}
              onPress={() => handleSwitch(r)}
            >
              <ThemedText>{t(`role.${r}`)}{r === activeView ? ' ✓' : ''}</ThemedText>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  roleText: { fontSize: 13 },
});
