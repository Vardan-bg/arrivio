import { Pressable } from '@/components/ui/pressable';
import { lhref, pathInArea } from '@/lib/i18n/href';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, usePathname } from 'expo-router';
import {
  Bell,
  Building2,
  Check,
  ChevronRight,
  LogOut,
  Monitor,
  Moon,
  Scale,
  Settings,
  Settings2,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  Users,
  type LucideIcon,
} from '@/components/icons';

import { ThemedText } from '@/components/themed-text';
import { PremiumLock } from '@/components/premium';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth, type UserRole } from '@/contexts/auth';
import { useThemeContext, type ThemePreference } from '@/contexts/theme';
import { getAccountSubscription, type Entitlements } from '@/lib/api/account';
import { dashboardForRole, signOutLanding } from '@/lib/role-dashboards';

const THEME_OPTIONS: {
  value: ThemePreference;
  icon: typeof Sun;
  labelKey: string;
}[] = [
  { value: 'system', icon: Monitor, labelKey: 'common.themeSystem' },
  { value: 'light', icon: Sun, labelKey: 'common.themeLight' },
  { value: 'dark', icon: Moon, labelKey: 'common.themeDark' },
];

function rowBackground(hovered: boolean, pressed: boolean, theme: ReturnType<typeof useTheme>) {
  if (pressed) return { backgroundColor: theme.buttonPressedBackground };
  if (hovered) return { backgroundColor: theme.backgroundElement };
  return undefined;
}

type MenuRowProps = {
  icon?: LucideIcon;
  label: string;
  href?: string;
  onPress?: () => void;
  danger?: boolean;
  trailing?: ReactNode;
  testID?: string;
};

function MenuRow({ icon: Icon, label, href, onPress, danger, trailing, testID }: MenuRowProps) {
  const theme = useTheme();
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      href={href}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.menuItem,
        rowBackground(hovered, pressed, theme),
      ]}
    >
      {Icon ? (
        <Icon size={16} color={danger ? theme.danger : theme.textSecondary} />
      ) : null}
      <View style={styles.menuItemBody}>
        <ThemedText
          testID={testID ? `${testID}-label` : undefined}
          themeColor={danger ? 'danger' : 'text'}
          numberOfLines={1}
        >
          {label}
        </ThemedText>
      </View>
      {trailing}
    </Pressable>
  );
}

function Divider() {
  const theme = useTheme();
  return <View style={[styles.divider, { backgroundColor: theme.border }]} />;
}

function ThemeOption({
  active,
  icon: Icon,
  label,
  onPress,
}: {
  active: boolean;
  icon: typeof Sun;
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.themeOption,
        active && { backgroundColor: theme.backgroundSelected },
        !active && rowBackground(hovered, pressed, theme),
      ]}
    >
      <Icon size={14} color={active ? theme.primary : theme.textSecondary} />
    </Pressable>
  );
}

function RoleChip({
  label,
  selected,
  href,
  onPress,
}: {
  label: string;
  selected: boolean;
  href: string;
  onPress: (event?: GestureResponderEvent) => void;
}) {
  const theme = useTheme();
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      href={href}
      replace
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.roleChip,
        {
          borderColor: selected ? theme.primary : theme.border,
          backgroundColor: selected
            ? theme.backgroundSelected
            : pressed
              ? theme.buttonPressedBackground
              : hovered
                ? theme.backgroundElement
                : 'transparent',
        },
      ]}
    >
      <ThemedText
        type="small"
        themeColor={selected ? 'primary' : 'textSecondary'}
        style={selected ? styles.roleChipSelected : undefined}
      >
        {label}
      </ThemedText>
      {selected && <Check size={12} color={theme.primary} />}
    </Pressable>
  );
}

export function HeaderRight() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const windowSize = useWindowDimensions();
  const { availableRoles, switchView, signOut, activeView, user, profile, enableOwnerRole } =
    useAuth();
  const { preference, setPreference } = useThemeContext();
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
  const clientsUnlocked = features?.clients === true;

  const switchableRoles = availableRoles;
  // Owner role (or being in the owner area) → Business plans; otherwise Personal.
  const inOwnerArea = pathInArea(pathname, 'owner') || pathInArea(pathname, 'organizations');
  const subscriptionKind = activeView === 'owner' || inOwnerArea ? 'owner' : 'consumer';

  function handleSwitch(r: UserRole) {
    switchView(r);
    setShowDropdown(false);
  }

  const close = () => setShowDropdown(false);

  const roleLabel = t(`role.${activeView}`);
  const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ');
  const identityLabel = user?.email || name || roleLabel;
  const accountHref = `${lhref('')}/account`;

  return (
    <View style={styles.wrapper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('common.settings')}
        onPress={() => setShowDropdown(true)}
        style={styles.roleButton}
        hitSlop={8}
      >
        <Settings size={20} color={theme.text} />
      </Pressable>

      {/*
        The menu lives in a Modal, not an absolutely-positioned view: the header
        is a separate native layer from the screen content, so a plain dropdown
        was clipped or hidden behind the page (Android especially). A Modal
        renders above everything on every platform; the transparent backdrop
        also closes it on outside tap.
      */}
      <Modal visible={showDropdown} transparent animationType="fade" onRequestClose={close}>
        <View
          style={[styles.backdrop, { paddingTop: insets.top + 48 }]}
        >
          {/* Backdrop is a sibling of the menu, not its parent: a tap on the
              menu must not bubble to the close handler (RN's stopPropagation
              on Pressable is unreliable). */}
          <Pressable style={StyleSheet.absoluteFill} onPress={close} />
          <View
            accessibilityRole="menu"
            style={[
              styles.dropdown,
              { backgroundColor: theme.background, borderColor: theme.border },
            ]}
          >
            <ScrollView
              style={{ maxHeight: Math.max(240, windowSize.height - insets.top - 112) }}
              contentContainerStyle={styles.dropdownContent}
            >
              {user && (
                <>
                  <MenuRow
                    testID="settings-identity"
                    icon={User}
                    label={identityLabel}
                    href={accountHref}
                    onPress={close}
                    trailing={<ChevronRight size={16} color={theme.textSecondary} />}
                  />
                  <Divider />
                </>
              )}

              {switchableRoles.length > 1 && (
                <>
                  <View style={styles.section}>
                    <ThemedText
                      type="small"
                      themeColor="textSecondary"
                      style={styles.sectionTitle}
                    >
                      {t('settingsHub.switchMode')}
                    </ThemedText>
                    <View style={styles.roleRow}>
                      {switchableRoles.map((r) => (
                        <RoleChip
                          key={r}
                          label={t(`role.${r}`)}
                          selected={r === activeView}
                          href={dashboardForRole(r)}
                          onPress={(event) => {
                            if (r === activeView) {
                              event?.preventDefault();
                              close();
                            } else {
                              handleSwitch(r);
                            }
                          }}
                        />
                      ))}
                    </View>
                  </View>
                  <Divider />
                </>
              )}

              <MenuRow
                testID="settings-alerts"
                icon={Bell}
                label={t('nav.alerts')}
                href={`${lhref('')}/user/watches`}
                onPress={close}
              />
              <Divider />

              {/* Pro workspace lives in the consumer area. */}
              {subscriptionKind === 'consumer' && (
                <>
                  <PremiumLock
                    locked={!clientsUnlocked}
                    onLockedHref={`${lhref('')}/features`}
                    onLockedPress={close}
                  >
                    <MenuRow
                      testID="settings-clients"
                      icon={Users}
                      label={t('clients.title')}
                      href={`${lhref('')}/user/clients`}
                      onPress={close}
                    />
                  </PremiumLock>
                  <Divider />
                </>
              )}

              {/* Roles are additive on one account: a customer adds the business
                  role here, no sign-out or second account. */}
              {user && profile && !profile.is_queue_owner && (
                <>
                  <MenuRow
                    icon={Building2}
                    label={t('auth.addBusinessTools')}
                    onPress={() => {
                      close();
                      void (async () => {
                        const result = await enableOwnerRole();
                        if (!result.error) {
                          switchView('owner');
                          router.replace(dashboardForRole('owner') as any);
                        }
                      })();
                    }}
                  />
                  <Divider />
                </>
              )}

              <MenuRow
                icon={Sparkles}
                label={t('account.subscription')}
                href={`${lhref('')}/account/subscription?kind=${subscriptionKind}`}
                onPress={close}
              />
              <MenuRow
                icon={ShieldCheck}
                label={t('account.security.title')}
                href={`${lhref('')}/account/security`}
                onPress={close}
              />
              <MenuRow
                icon={Scale}
                label={t('legal.title')}
                href={`${lhref('')}/legal/`}
                onPress={close}
              />
              {profile?.is_admin && (
                <>
                  <Divider />
                  <MenuRow
                    icon={Settings2}
                    label={t('adminDash.title')}
                    href={`${lhref('')}/admin`}
                    onPress={close}
                  />
                </>
              )}

              <Divider />

              <View style={styles.menuItem}>
                <View style={styles.menuItemBody}>
                  <ThemedText>{t('common.theme')}</ThemedText>
                </View>
                {/* System / Light / Dark — a manual choice always wins over the OS. */}
                <View style={styles.themeOptions}>
                  {THEME_OPTIONS.map((option) => (
                    <ThemeOption
                      key={option.value}
                      active={preference === option.value}
                      icon={option.icon}
                      label={t(option.labelKey)}
                      onPress={() => setPreference(option.value)}
                    />
                  ))}
                </View>
              </View>

              <Divider />

              <MenuRow
                icon={LogOut}
                label={t('auth.signOut')}
                danger
                onPress={() => signOut(signOutLanding(pathname))}
              />
            </ScrollView>
          </View>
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
    paddingRight: Spacing.three,
  },
  dropdown: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: Spacing.one,
    minWidth: 240,
    maxWidth: 320,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  dropdownContent: { paddingVertical: Spacing.half },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.two,
    marginHorizontal: Spacing.one,
    borderRadius: 8,
  },
  menuItemBody: { flex: 1, gap: Spacing.half },
  divider: { height: 1, marginVertical: Spacing.one, marginHorizontal: Spacing.one },
  section: { paddingHorizontal: Spacing.one, paddingVertical: Spacing.one, gap: Spacing.one },
  sectionTitle: { paddingHorizontal: Spacing.one },
  roleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  roleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.half,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  roleChipSelected: { fontWeight: '700' },
  themeOptions: { flexDirection: 'row', gap: Spacing.one },
  themeOption: {
    padding: Spacing.one,
    borderRadius: 6,
    minWidth: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
