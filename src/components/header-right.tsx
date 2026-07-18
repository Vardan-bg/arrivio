import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth, type UserRole } from '@/contexts/auth';

const DASHBOARDS: Record<UserRole, string> = {
  owner: '/(app)/owner',
  user: '/(app)/user',
  operator: '/(app)/operator',
};

export function HeaderRight() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { availableRoles, switchView, signOut, activeView } = useAuth();
  const [showSwitcher, setShowSwitcher] = useState(false);

  const switchableRoles = availableRoles.filter((r) => r !== 'operator');

  function handleSwitch(r: UserRole) {
    switchView(r);
    setShowSwitcher(false);
    router.replace(DASHBOARDS[r] as any);
  }

  return (
    <ThemedView style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two, position: 'relative' }}>
      <Pressable onPress={() => setShowSwitcher(!showSwitcher)}>
        <ThemedText style={styles.roleText}>{t(`role.${activeView}`)} ▽</ThemedText>
      </Pressable>
      <Pressable onPress={() => { signOut(); router.replace('/sign-in'); }}>
        <ThemedText style={{ color: 'red' }}>{t('auth.signOut')}</ThemedText>
      </Pressable>
      {showSwitcher && switchableRoles.length > 1 && (
        <ThemedView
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
        </ThemedView>
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  roleText: { fontSize: 13 },
});
