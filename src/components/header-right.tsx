import { lhref } from '@/lib/i18n/href';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { router, usePathname } from 'expo-router';
import { Bell, Check, LogOut, Moon, Settings, Sparkles, Sun, Users } from 'lucide-react-native';

import { ThemedText } from '@/components/themed-text';
import { PremiumLock } from '@/components/premium';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth, type UserRole } from '@/contexts/auth';
import { useThemeContext } from '@/contexts/theme';
import { getAccountSubscription, type Entitlements } from '@/lib/api/account';

const DASHBOARDS: Record<UserRole, string> = {
  owner: `${lhref('')}/owner`,
  user: lhref('/'),
  operator: `${lhref('')}/operator`,
  monitor: lhref('/'),
  reviewer: `${lhref('')}/admin/orgs`,
};

export function HeaderRight() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { availableRoles, switchView, signOut, activeView, user, profile } = useAuth();
  const { preference, toggleTheme } = useThemeContext();
  const [showRoles, setShowRoles] = useState(false);
  const pathname = usePathname();
  const [showDropdown, setShowDropdown] = useState(false);
  // Keyed by user id so a previous account's entitlements never leak.
  const [ent, setEnt] = useState<{ userId: string; features: Entitlements } | null>(null);

  useEffect(() => {
    const userId = user?.id;
    if (!userId) return;
    let cancelled = false;
    getAccountSubscription('consumer')
      .then(({ features }) => {
        if (!cancelled) setEnt({ userId, features });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const features = user && ent?.userId === user.id ? ent.features : null;
  const freedUnlocked = features?.freed_slots === true;
  const clientsUnlocked = features?.clients === true;

  const switchableRoles = availableRoles;
  // The area the user is actually looking at decides which subscription product
  // the entry opens; the saved role can lag behind after a reload or a deep link
  // into the other area, so it is not used here.
  const inOwnerArea = pathname.startsWith('/owner') || pathname.startsWith('/organizations');
  const subscriptionKind = inOwnerArea ? 'owner' : 'consumer';

  function handleSwitch(r: UserRole) {
    switchView(r);
    setShowDropdown(false);
    router.replace(DASHBOARDS[r] as any);
  }

  const close = () => setShowDropdown(false);

  return (
    <View style={styles.wrapper}>
      <Pressable onPress={() => setShowDropdown(true)} style={styles.roleButton} hitSlop={8}>
        <Settings size={20} color={theme.text} />
      </Pressable>

      {/*
        The menu lives in a Modal, not an absolutely-positioned view: the header
        is a separate native layer from the screen content, so a plain dropdown
        was clipped or hidden behind the page (Android especially). A Modal
        renders above everything on every platform; the transparent backdrop
        also closes it on outside tap.
      */}
      <Modal
        visible={showDropdown}
        transparent
        animationType="fade"
        onRequestClose={close}
      >
        <View style={styles.backdrop}>
          {/* Backdrop is a sibling of the menu, not its parent: a tap on the
              menu must not bubble to the close handler (RN's stopPropagation
              on Pressable is unreliable). */}
          <Pressable style={StyleSheet.absoluteFill} onPress={close} />
          <Pressable
            style={[
              styles.dropdown,
              { backgroundColor: theme.backgroundSelected, borderColor: theme.border },
            ]}
          >
            {/* Who is signed in — first line, so it is always answerable. */}
            {user?.email && (
              <>
                <View style={styles.identity}>
                  <ThemedText type="smallBold" numberOfLines={1}>
                    {user.email}
                  </ThemedText>
                </View>
                <View style={[styles.divider, { backgroundColor: theme.border }]} />
              </>
            )}
            {switchableRoles.length > 1 && (
              <>
                {/* Collapsed role selector: one line until tapped, so a long
                    role list doesn't dominate the menu. */}
                <Pressable
                  accessibilityRole="button"
                  style={styles.menuItem}
                  onPress={() => setShowRoles((v) => !v)}
                >
                  <View style={styles.menuItemLeft}>
                    <ThemedText>
                      {t('common.settings')}: {t(`role.${activeView}`)}
                    </ThemedText>
                  </View>
                  <ThemedText themeColor="textSecondary">{showRoles ? '▾' : '▸'}</ThemedText>
                </Pressable>
                {showRoles &&
                  switchableRoles.map((r) => (
                    <Pressable
                      key={r}
                      accessibilityRole="button"
                      style={styles.menuItem}
                      onPress={() => {
                        handleSwitch(r);
                        setShowRoles(false);
                      }}
                    >
                      <ThemedText>{t(`role.${r}`)}</ThemedText>
                      {r === activeView && <Check size={14} color={theme.text} />}
                    </Pressable>
                  ))}
                <View style={[styles.divider, { backgroundColor: theme.border }]} />
              </>
            )}
            <Pressable accessibilityRole="button" onPress={toggleTheme} style={styles.menuItem}>
              <View style={styles.menuItemLeft}>
                {preference === 'light' ? (
                  <Sun size={14} color={theme.text} />
                ) : (
                  <Moon size={14} color={theme.text} />
                )}
                <ThemedText>{t('common.theme')}</ThemedText>
              </View>
              <View style={[styles.switchTrack, { backgroundColor: theme.border }]}>
                <View
                  style={[
                    styles.switchKnob,
                    {
                      backgroundColor: theme.text,
                      alignSelf: preference === 'light' ? 'flex-start' : 'flex-end',
                    },
                  ]}
                />
              </View>
            </Pressable>
            <View style={[styles.divider, { backgroundColor: theme.border }]} />
            {/* User area → Personal plans, owner area → Business plans.
                Operators have no subscription product, so the entry is hidden. */}
            {activeView !== 'operator' && (
              <>
                {/* Subscriber feature: locked (dimmed, inert, hinted) for free accounts. */}
                <PremiumLock
                  locked={!freedUnlocked}
                  onLockedPress={() => {
                    close();
                    router.push(`${lhref('')}/account/features` as any);
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      close();
                      router.push(`${lhref('')}/user/watches` as any);
                    }}
                    style={styles.menuItem}
                  >
                    <View style={styles.menuItemLeft}>
                      <Bell size={14} color={theme.text} />
                      <ThemedText>{t('freedSlots.myWatches')}</ThemedText>
                    </View>
                  </Pressable>
                </PremiumLock>
                <View style={[styles.divider, { backgroundColor: theme.border }]} />
                {/* Pro workspace lives in the consumer area. */}
                {subscriptionKind === 'consumer' && (
                  <>
                    <PremiumLock
                      locked={!clientsUnlocked}
                      onLockedPress={() => {
                        close();
                        router.push(`${lhref('')}/account/features` as any);
                      }}
                    >
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          close();
                          router.push(`${lhref('')}/user/clients` as any);
                        }}
                        style={styles.menuItem}
                      >
                        <View style={styles.menuItemLeft}>
                          <Users size={14} color={theme.text} />
                          <ThemedText>{t('clients.title')}</ThemedText>
                        </View>
                      </Pressable>
                    </PremiumLock>
                    <View style={[styles.divider, { backgroundColor: theme.border }]} />
                  </>
                )}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    close();
                    router.push(`${lhref('')}/account/subscription?kind=${subscriptionKind}` as any);
                  }}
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
            {profile?.is_admin && (
              <>
                <View style={[styles.divider, { backgroundColor: theme.border }]} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    close();
                    router.push(`${lhref('')}/admin/seo` as any);
                  }}
                  style={styles.menuItem}
                >
                  <View style={styles.menuItemLeft}>
                    <ThemedText>{t('admin.seoTitle', 'Search indexing')}</ThemedText>
                  </View>
                </Pressable>
              </>
            )}
            <Pressable accessibilityRole="button" onPress={() => signOut()} style={styles.menuItem}>
              <View style={styles.menuItemLeft}>
                <LogOut size={14} color={theme.danger} />
                <ThemedText themeColor="danger">{t('auth.signOut')}</ThemedText>
              </View>
            </Pressable>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingRight: Spacing.three,
  },
  roleButton: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  backdrop: {
    flex: 1,
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    paddingTop: 44,
    paddingRight: Spacing.three,
  },
  dropdown: {
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: Spacing.one,
    minWidth: 190,
  },
  menuLabel: {
    fontSize: 11,
    fontWeight: '600',
    paddingHorizontal: Spacing.two,
    paddingTop: Spacing.one,
    opacity: 0.6,
  },
  identity: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.two, maxWidth: 260 },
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
});
