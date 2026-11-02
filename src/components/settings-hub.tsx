import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import {
  BarChart3,
  Bell,
  Building2,
  ChevronRight,
  Info,
  Link2,
  List,
  LogOut,
  Scale,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from 'lucide-react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Pressable } from '@/components/ui/pressable';
import { Spacing, contentColumn } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useBottomTabsContentInset } from '@/hooks/use-bottom-tabs-content-inset';
import { useTheme } from '@/hooks/use-theme';
import { getMyOrganization } from '@/lib/api/organizations';
import { lhref } from '@/lib/i18n/href';
import { dashboardForRole, signOutLanding } from '@/lib/role-dashboards';
import type { Organization } from '@/types/entities';

type HubMode = 'user' | 'owner';

type HubRowProps = {
  icon: LucideIcon;
  label: string;
  hint?: string;
  onPress: () => void;
  danger?: boolean;
};

function HubRow({ icon: Icon, label, hint, onPress, danger }: HubRowProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          borderColor: theme.border,
          backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement,
        },
      ]}
    >
      <Icon size={18} color={danger ? theme.danger : theme.text} />
      <View style={styles.rowBody}>
        <ThemedText themeColor={danger ? 'danger' : 'text'}>{label}</ThemedText>
        {hint ? (
          <ThemedText type="small" themeColor="textSecondary">
            {hint}
          </ThemedText>
        ) : null}
      </View>
      {!danger && <ChevronRight size={18} color={theme.textSecondary} />}
    </Pressable>
  );
}

function SectionTitle({ children }: { children: string }) {
  return (
    <ThemedText type="smallBold" themeColor="textSecondary" style={styles.sectionTitle}>
      {children}
    </ThemedText>
  );
}

/**
 * Shared account/business hub behind the mobile "Account" and "More" tabs.
 * Desktop keeps the gear menu; this screen gives phones the same destinations
 * as a real route with browser/native history.
 */
export function SettingsHub({ mode }: { mode: HubMode }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const bottomInset = useBottomTabsContentInset();
  const pathname = usePathname();
  const {
    user,
    profile,
    activeView,
    availableRoles,
    switchView,
    signOut,
    enableOwnerRole,
  } = useAuth();
  const [org, setOrg] = useState<Organization | null>(null);
  const [addingBusiness, setAddingBusiness] = useState(false);

  useEffect(() => {
    if (mode !== 'owner') return;
    let cancelled = false;
    getMyOrganization()
      .then((value) => {
        if (!cancelled) setOrg(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mode]);

  function open(path: string) {
    router.push(lhref(path) as never);
  }

  function handleSwitch(role: (typeof availableRoles)[number]) {
    switchView(role);
    router.replace(dashboardForRole(role) as never);
  }

  async function handleAddBusiness() {
    setAddingBusiness(true);
    try {
      const result = await enableOwnerRole();
      if (!result.error) {
        switchView('owner');
        router.replace(dashboardForRole('owner') as never);
      }
    } catch {
      // Keep the account on the current view; the action can be retried.
    } finally {
      setAddingBusiness(false);
    }
  }

  const section = mode === 'owner' ? 'owner' : 'user';

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scroll,
        bottomInset > 0 && { paddingBottom: Spacing.four + bottomInset },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <ThemedView style={[styles.identity, { borderColor: theme.border }]}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {user?.email ?? t(`role.${activeView}`)}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t(`role.${activeView}`)}
        </ThemedText>
      </ThemedView>

      {availableRoles.length > 1 && (
        <View style={styles.section}>
          <SectionTitle>{t('settingsHub.switchMode')}</SectionTitle>
          <View style={styles.roleRow}>
            {availableRoles.map((role) => {
              const selected = role === activeView;
              return (
                <Pressable
                  key={role}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    if (!selected) handleSwitch(role);
                  }}
                  style={[
                    styles.roleChip,
                    {
                      borderColor: selected ? theme.primary : theme.border,
                      backgroundColor: selected ? theme.backgroundSelected : 'transparent',
                    },
                  ]}
                >
                  <ThemedText
                    type="small"
                    themeColor={selected ? 'primary' : 'textSecondary'}
                    style={selected ? styles.roleChipSelected : undefined}
                  >
                    {t(`role.${role}`)}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {section === 'owner' ? (
        <View style={styles.section}>
          <SectionTitle>{t('settingsHub.businessTools')}</SectionTitle>
          {org && (
            <HubRow
              icon={Building2}
              label={t('org.detail')}
              hint={org.name ?? undefined}
              onPress={() => open(`/organizations/${org.id}`)}
            />
          )}
          <HubRow icon={List} label={t('nav.queues')} onPress={() => open('/owner/queues')} />
          <HubRow
            icon={BarChart3}
            label={t('org.analytics')}
            onPress={() => open('/owner/analytics')}
          />
          <HubRow
            icon={Link2}
            label={t('webhooks.title')}
            onPress={() => open('/owner/webhooks')}
          />
          <HubRow
            icon={Sparkles}
            label={t('account.subscription')}
            hint={t('account.kind.owner')}
            onPress={() => open('/account/subscription?kind=owner')}
          />
          <HubRow
            icon={ShieldCheck}
            label={t('account.security.title')}
            onPress={() => open('/account/security')}
          />
        </View>
      ) : (
        <View style={styles.section}>
          <SectionTitle>{t('account.kind.consumer')}</SectionTitle>
          <HubRow
            icon={Sparkles}
            label={t('account.subscription')}
            hint={t('account.kind.consumer')}
            onPress={() => open('/account/subscription?kind=consumer')}
          />
          <HubRow
            icon={Bell}
            label={t('freedSlots.myWatches')}
            onPress={() => open('/user/watches')}
          />
          <HubRow
            icon={ShieldCheck}
            label={t('account.security.title')}
            onPress={() => open('/account/security')}
          />
        </View>
      )}

      {profile && !profile.is_queue_owner && (
        <View style={styles.section}>
          <Button
            title={addingBusiness ? t('common.loading') : t('auth.addBusinessTools')}
            variant="secondary"
            disabled={addingBusiness}
            onPress={() => void handleAddBusiness()}
          />
          <ThemedText type="small" themeColor="textSecondary">
            {t('role.ownerHint')}
          </ThemedText>
        </View>
      )}

      <View style={styles.section}>
        <SectionTitle>{t('settingsHub.more')}</SectionTitle>
        <HubRow icon={Info} label={t('features.title')} onPress={() => open('/features')} />
        <HubRow icon={Scale} label={t('legal.title')} onPress={() => open('/legal')} />
        {profile?.is_admin && (
          <HubRow
            icon={ShieldCheck}
            label={t('adminDash.title')}
            onPress={() => open('/admin')}
          />
        )}
      </View>

      <View style={styles.section}>
        <HubRow
          icon={LogOut}
          label={t('auth.signOut')}
          danger
          onPress={() => signOut(signOutLanding(pathname))}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: Spacing.four,
    gap: Spacing.three,
    ...contentColumn(),
  },
  identity: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.half,
  },
  section: { gap: Spacing.two },
  sectionTitle: { marginTop: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: 1,
    borderRadius: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  rowBody: { flex: 1, gap: Spacing.half },
  roleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  roleChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  roleChipSelected: { fontWeight: '700' },
});

