import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth, type UserRole } from '@/contexts/auth';
import { useThemeContext } from '@/contexts/theme';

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
  const { preference, toggleTheme } = useThemeContext();
  const [showDropdown, setShowDropdown] = useState(false);

  const switchableRoles = availableRoles;

  function handleSwitch(r: UserRole) {
    switchView(r);
    setShowDropdown(false);
    router.replace(DASHBOARDS[r] as any);
  }

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two, position: 'relative', paddingRight: Spacing.three }}>
      <Pressable onPress={() => setShowDropdown(!showDropdown)}>
        <ThemedText style={styles.roleText}>{t(`role.${activeView}`)} ▽</ThemedText>
      </Pressable>
      <Pressable onPress={() => signOut()}>
        <ThemedText style={{ color: 'red' }}>{t('auth.signOut')}</ThemedText>
      </Pressable>
      {showDropdown && (
        <View
          style={{
            position: 'absolute', top: 28, right: 0, backgroundColor: theme.backgroundSelected,
            borderRadius: 8, padding: Spacing.one, zIndex: 100, minWidth: 140,
          }}
        >
          {switchableRoles.length > 1 && (
            <>
              <ThemedText style={{ fontSize: 11, fontWeight: '600', paddingHorizontal: Spacing.two, paddingTop: Spacing.one, opacity: 0.6 }}>{t('common.settings')}</ThemedText>
              {switchableRoles.map((r) => (
                <Pressable
                  key={r}
                  style={{ paddingVertical: Spacing.one, paddingHorizontal: Spacing.two }}
                  onPress={() => handleSwitch(r)}
                >
                  <ThemedText>{t(`role.${r}`)}{r === activeView ? ' ✓' : ''}</ThemedText>
                </Pressable>
              ))}
              <View style={{ height: 1, backgroundColor: theme.border, marginVertical: Spacing.one }} />
            </>
          )}
          <Pressable
            onPress={toggleTheme}
            style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: Spacing.one, paddingHorizontal: Spacing.two, gap: Spacing.two }}
          >
            <ThemedText style={{ fontSize: 11 }}>{preference === 'light' ? '☀️' : '🌙'}</ThemedText>
            <View style={{ width: 28, height: 16, borderRadius: 8, backgroundColor: theme.border, justifyContent: 'center', paddingHorizontal: 2 }}>
              <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: theme.text, alignSelf: preference === 'light' ? 'flex-start' : 'flex-end' }} />
            </View>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  roleText: { fontSize: 13 },
});
