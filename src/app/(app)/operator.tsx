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
import { getMyOperatorQueues } from '@/lib/api/queues';
import { getMyPendingInvitations } from '@/lib/api/invitations';
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';

type Queue = Tables<'queues'>;

const DASHBOARDS: Record<UserRole, string> = {
  owner: '/(app)/owner',
  user: '/(app)/user',
  operator: '/(app)/operator',
};

export default function OperatorDashboard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user, profile, availableRoles, switchView, signOut, activeView } = useAuth();
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [ticketCounts, setTicketCounts] = useState<Record<string, number>>({});
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const switchableRoles = useMemo(() => availableRoles.filter((r) => r !== 'operator'), [availableRoles]);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      setLoading(true);
      getMyPendingInvitations().then((invites) => setPendingCount(invites.length));
      getMyOperatorQueues().then(async (d) => {
        setQueues(d);
        const counts: Record<string, number> = {};
        for (const q of d) {
          const { count } = await supabase.from('tickets').select('id', { count: 'exact', head: true }).eq('queue_id', q.id).in('status', ['pending', 'called', 'in_progress']);
          counts[q.id] = count ?? 0;
        }
        setTicketCounts(counts);
        setLoading(false);
      });
    }, [user])
  );

  // Guard: only operators can access
  if (activeView !== 'operator' && !profile?.is_operator) {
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
            {switchableRoles.length > 1 && (
              <Pressable style={styles.roleBadge} onPress={() => setShowSwitcher(!showSwitcher)}>
                <ThemedText style={styles.roleBadgeText}>{t('role.operator')} ▽</ThemedText>
              </Pressable>
            )}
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
        data={queues}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <ThemedView style={styles.center}>
            <ThemedText>{t('home.noQueues')}</ThemedText>
            {pendingCount > 0 && <ThemedText type="small">{t('queue.manage.pendingInvites')}: {pendingCount}</ThemedText>}
          </ThemedView>
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`/(app)/operator/queues/${item.id}` as any)}>
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="subtitle">{item.name}</ThemedText>
              {item.description && <ThemedText>{item.description}</ThemedText>}
              <ThemedText type="small">{t(`queue.modeName.${item.mode}`)} · {t(`queue.statusName.${item.status}`)}</ThemedText>
              <ThemedText type="small">{ticketCounts[item.id] ?? 0} tickets</ThemedText>
            </ThemedView>
          </Pressable>
        )}
      />

      <Pressable style={styles.linkBtn} onPress={() => router.push('/(app)/invitations' as any)}>
        <ThemedText style={styles.btnText}>
          {t('queue.manage.pendingInvites')}{pendingCount > 0 ? ` (${pendingCount})` : ''}
        </ThemedText>
      </Pressable>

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
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  btnText: { color: '#fff', fontWeight: '600' },
  linkBtn: { marginHorizontal: Spacing.four, backgroundColor: '#4a7c59', padding: Spacing.two, borderRadius: 8, alignItems: 'center' },
  signOutBtn: { margin: Spacing.four, backgroundColor: '#666', padding: Spacing.two, borderRadius: 8, alignItems: 'center' },
});
