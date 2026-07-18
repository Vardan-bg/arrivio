import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, router, useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth, type UserRole } from '@/contexts/auth';
import { getMyOrganizations } from '@/lib/api/organizations';
import { getMyQueues } from '@/lib/api/queues';
import type { Tables } from '@/types/database';

type Organization = Tables<'organizations'>;
type Queue = Tables<'queues'>;

const DASHBOARDS: Record<UserRole, string> = {
  owner: '/(app)/owner',
  user: '/(app)/user',
  operator: '/(app)/operator',
};

export default function OwnerDashboard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user, profile, availableRoles, switchView, signOut, activeView } = useAuth();
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [loading, setLoading] = useState(true);

  const switchableRoles = useMemo(() => availableRoles.filter((r) => r !== 'operator'), [availableRoles]);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      setLoading(true);
      Promise.all([
        getMyOrganizations(user.id),
        getMyQueues(user.id),
      ]).then(([orgsData, queuesData]) => {
        setOrgs(orgsData);
        setQueues(queuesData);
        setLoading(false);
      });
    }, [user])
  );

  // Guard: only owners can access
  if (activeView !== 'owner' && !profile?.is_queue_owner) {
    return <Redirect href={'/(app)/user' as any} />;
  }

  function handleSwitch(r: UserRole) {
    switchView(r);
    setShowSwitcher(false);
    router.replace(DASHBOARDS[r] as any);
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.header}>
        <ThemedView style={styles.headerRow}>
          <ThemedText type="title">{t('common.appName')}</ThemedText>
          <ThemedView style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
            <Pressable onPress={() => { signOut(); router.replace('/sign-in'); }}>
              <ThemedText style={{ color: 'red' }}>{t('auth.signOut')}</ThemedText>
            </Pressable>
            <Pressable style={styles.roleBadge} onPress={() => setShowSwitcher(!showSwitcher)}>
              <ThemedText style={styles.roleBadgeText}>{t('role.owner')} ▽</ThemedText>
            </Pressable>
          </ThemedView>
        </ThemedView>
        <ThemedText>{t('home.welcome')}{profile?.first_name ? `, ${profile.first_name}` : ''}!</ThemedText>

        {showSwitcher && switchableRoles.length > 1 && (
          <ThemedView type="backgroundSelected" style={styles.switcher}>
            {switchableRoles.map((r) => (
              <Pressable
                key={r}
                style={[styles.switcherItem, r === activeView && { backgroundColor: theme.backgroundSelected }]}
                onPress={() => handleSwitch(r)}
              >
                <ThemedText>{t(`role.${r}`)}{r === activeView ? ' ✓' : ''}</ThemedText>
              </Pressable>
            ))}
          </ThemedView>
        )}
      </ThemedView>

      <FlatList
        data={orgs}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <ThemedView style={{ gap: Spacing.two, marginBottom: Spacing.one }}>
            <Pressable style={styles.primaryBtn} onPress={() => router.push('/(app)/create-org' as any)}>
              <ThemedText style={styles.btnText}>{t('org.create')}</ThemedText>
            </Pressable>
            {orgs.length === 0 && <ThemedText>{t('home.noOrgs')}</ThemedText>}
          </ThemedView>
        }
        ListEmptyComponent={
          <ThemedView style={styles.center}>
            <ThemedText>{t('home.noOrgsDesc')}</ThemedText>
          </ThemedView>
        }
        renderItem={({ item: org }) => {
          const orgQueues = queues.filter((q) => q.organization_id === org.id);
          return (
            <Pressable onPress={() => router.push(`/(app)/organizations/${org.id}` as any)}>
              <ThemedView type="backgroundElement" style={styles.orgCard}>
                <ThemedText type="subtitle">{org.name}</ThemedText>
                {org.description && <ThemedText>{org.description}</ThemedText>}
                {org.address && <ThemedText type="small">{org.address}</ThemedText>}
                {orgQueues.length > 0 && (
                  <ThemedView style={styles.queueList}>
                    <ThemedText type="smallBold">{t('org.queues')}:</ThemedText>
                    {orgQueues.map((q) => (
                      <Pressable key={q.id} onPress={() => router.push(`/(app)/owner/queues/${q.id}` as any)}>
                        <ThemedView style={styles.queueItem}>
                          <ThemedText>{q.name}</ThemedText>
                          <ThemedText type="small">
                            {t(`queue.modeName.${q.mode}`)} · {t(`queue.statusName.${q.status}`)}
                          </ThemedText>
                        </ThemedView>
                      </Pressable>
                    ))}
                  </ThemedView>
                )}
                {orgQueues.length === 0 && (
                  <ThemedText type="small">{t('org.noQueues')}</ThemedText>
                )}
              </ThemedView>
            </Pressable>
          );
        }}
      />

      <Pressable style={styles.signOutBtn} onPress={signOut}>
        <ThemedText style={styles.btnText}>{t('auth.signOut')}</ThemedText>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  header: { padding: Spacing.four, paddingBottom: Spacing.two, gap: Spacing.one },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  roleBadge: {
    backgroundColor: '#444',
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: 16,
  },
  roleBadgeText: { color: '#fff', fontSize: 13 },
  switcher: { padding: Spacing.two, borderRadius: 8, gap: Spacing.one },
  switcherItem: { padding: Spacing.two, borderRadius: 6 },
  list: { padding: Spacing.four, gap: Spacing.three },
  orgCard: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, marginBottom: Spacing.two },
  queueList: { marginTop: Spacing.two, gap: Spacing.one, paddingLeft: Spacing.two },
  queueItem: { padding: Spacing.two, borderRadius: 6 },
  primaryBtn: { backgroundColor: '#333', paddingHorizontal: Spacing.four, paddingVertical: Spacing.two, borderRadius: 8 },
  btnText: { color: '#fff', fontWeight: '600' },
  signOutBtn: { margin: Spacing.four, backgroundColor: '#666', padding: Spacing.two, borderRadius: 8, alignItems: 'center' },
});
