import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';
import { Check, ChevronDown, LogOut, Moon, ShieldCheck, Sparkles, Sun } from 'lucide-react-native';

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
  const { availableRoles, switchView, signOut, activeView, profile } = useAuth();
  const { preference, toggleTheme } = useThemeContext();
  const [showDropdown, setShowDropdown] = useState(false);

  const switchableRoles = availableRoles;
  const isAdmin = !!profile?.is_admin;

  function handleSwitch(r: UserRole) {
    switchView(r);
    setShowDropdown(false);
    router.replace(DASHBOARDS[r] as any);
  }

  return (
    <View style={styles.wrapper}>
      <Pressable onPress={() => setShowDropdown(!showDropdown)} style={styles.roleButton}>
        <ThemedText style={styles.roleText}>{t(`role.${activeView}`)}</ThemedText>
        <ChevronDown size={14} color={theme.text} />
      </Pressable>
      {showDropdown && (
        <View
          style={[styles.dropdown, { backgroundColor: theme.backgroundSelected, borderColor: theme.border }]}
        >
          {switchableRoles.length > 1 && (
            <>
              <ThemedText style={styles.menuLabel}>{t('common.settings')}</ThemedText>
              {switchableRoles.map((r) => (
                <Pressable
                  key={r}
                  accessibilityRole="button"
                  style={styles.menuItem}
                  onPress={() => handleSwitch(r)}
                >
                  <ThemedText>{t(`role.${r}`)}</ThemedText>
                  {r === activeView && <Check size={14} color={theme.text} />}
                </Pressable>
              ))}
              <View style={[styles.divider, { backgroundColor: theme.border }]} />
            </>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={toggleTheme}
            style={styles.menuItem}
          >
            <View style={styles.menuItemLeft}>
              {preference === 'light' ? <Sun size={14} color={theme.text} /> : <Moon size={14} color={theme.text} />}
              <ThemedText>{t('common.theme')}</ThemedText>
            </View>
            <View style={[styles.switchTrack, { backgroundColor: theme.border }]}>
              <View
                style={[
                  styles.switchKnob,
                  { backgroundColor: theme.text, alignSelf: preference === 'light' ? 'flex-start' : 'flex-end' },
                ]}
              />
            </View>
          </Pressable>
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          {profile?.is_queue_owner && (
            <>
              <Pressable
                accessibilityRole="button"
                onPress={() => { setShowDropdown(false); router.push('/(app)/account/subscription' as any); }}
                style={styles.menuItem}
              >
                <View style={styles.menuItemLeft}>
                  <Sparkles size={14} color={theme.text} />
                  <ThemedText>{t('account.subscription')}</ThemedText>
                </View>
              </Pressable>
              <View style={[styles.divider, { backgroundColor: theme.border }]} />
            </>
          )}
          {isAdmin && (
            <>
              <Pressable
                accessibilityRole="button"
                onPress={() => { setShowDropdown(false); router.push('/(app)/admin/orgs' as any); }}
                style={styles.menuItem}
              >
                <View style={styles.menuItemLeft}>
                  <ShieldCheck size={14} color={theme.text} />
                  <ThemedText>{t('admin.title')}</ThemedText>
                </View>
              </Pressable>
              <View style={[styles.divider, { backgroundColor: theme.border }]} />
            </>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => signOut()}
            style={styles.menuItem}
          >
            <View style={styles.menuItemLeft}>
              <LogOut size={14} color={theme.danger} />
              <ThemedText themeColor="danger">{t('auth.signOut')}</ThemedText>
            </View>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, position: 'relative', paddingRight: Spacing.three },
  roleButton: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  dropdown: {
    position: 'absolute',
    top: 28,
    right: 0,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: Spacing.one,
    zIndex: 100,
    minWidth: 190,
  },
  menuLabel: { fontSize: 11, fontWeight: '600', paddingHorizontal: Spacing.two, paddingTop: Spacing.one, opacity: 0.6 },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.two,
  },
  menuItemLeft: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  divider: { height: 1, marginVertical: Spacing.one },
  switchTrack: { width: 28, height: 16, borderRadius: 8, justifyContent: 'center', paddingHorizontal: 2 },
  switchKnob: { width: 12, height: 12, borderRadius: 6 },
  roleText: { fontSize: 13 },
});
