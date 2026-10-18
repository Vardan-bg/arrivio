import { lhref } from '@/lib/i18n/href';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { RefreshableFlatList } from '@/components/refreshable';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useAuth, type UserRole } from '@/contexts/auth';
import { getMyOperatorQueues } from '@/lib/api/queues';
import { getMyPendingInvitations } from '@/lib/api/invitations';
import { getMyOperatorAssignmentIds } from '@/lib/api/operators';
import { dashboardForRole } from '@/lib/role-dashboards';
import { supabase } from '@/lib/supabase';
import type { Queue } from '@/types/entities';

export default function OperatorDashboard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user, profile, availableRoles, switchView, activeView } = useAuth();
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [ticketCounts, setTicketCounts] = useState<Record<string, number>>({});
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const switchableRoles = useMemo(
    () => availableRoles.filter((r) => r !== 'operator'),
    [availableRoles],
  );

  const channelsRef = useRef<ReturnType<typeof supabase.channel>[]>([]);

  const refetchCounts = useCallback(async () => {
    if (!profile) return;
    const d = await getMyOperatorQueues();
    setQueues(d);
    const counts: Record<string, number> = {};
    for (const q of d) {
      const myAsgnIds = await getMyOperatorAssignmentIds(
        q.id,
        profile.id,
        q.organization_id ?? undefined,
      );
      let total = 0;
      if (myAsgnIds.length > 0) {
        const [{ count: c1 }, { count: c2 }] = await Promise.all([
          supabase
            .from('tickets')
            .select('id', { count: 'exact', head: true })
            .eq('queue_id', q.id)
            .in('status', ['waiting', 'called', 'in_progress'])
            .is('assignment_id', null),
          supabase
            .from('tickets')
            .select('id', { count: 'exact', head: true })
            .eq('queue_id', q.id)
            .in('status', ['waiting', 'called', 'in_progress'])
            .in('assignment_id', myAsgnIds),
        ]);
        total = (c1 ?? 0) + (c2 ?? 0);
      } else {
        total = 0;
      }
      counts[q.id] = total;
    }
    setTicketCounts(counts);
    return d;
  }, [profile]);

  const load = useCallback(async () => {
    if (!user || !profile) return;
    const [invites] = await Promise.all([getMyPendingInvitations(), refetchCounts()]);
    setPendingCount(invites.length);
  }, [user, profile, refetchCounts]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load().finally(() => setLoading(false));
    }, [load]),
  );

  const { refreshing, onRefresh } = useRefresh(load);

  useEffect(() => {
    const qIds = queues.map((q) => q.id);
    if (qIds.length === 0 || !profile) return;

    const channels = qIds.map((qid) => {
      const ch = supabase
        .channel(`dash-tickets:${qid}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'tickets', filter: `queue_id=eq.${qid}` },
          () => {
            const queue = queues.find((q) => q.id === qid);
            getMyOperatorAssignmentIds(qid, profile.id, queue?.organization_id ?? undefined).then(
              (myAsgnIds) => {
                const p =
                  myAsgnIds.length > 0
                    ? Promise.all([
                        supabase
                          .from('tickets')
                          .select('id', { count: 'exact', head: true })
                          .eq('queue_id', qid)
                          .in('status', ['waiting', 'called', 'in_progress'])
                          .is('assignment_id', null),
                        supabase
                          .from('tickets')
                          .select('id', { count: 'exact', head: true })
                          .eq('queue_id', qid)
                          .in('status', ['waiting', 'called', 'in_progress'])
                          .in('assignment_id', myAsgnIds),
                      ]).then(([c1, c2]) => (c1.count ?? 0) + (c2.count ?? 0))
                    : Promise.resolve(0);
                p.then((t) => setTicketCounts((prev) => ({ ...prev, [qid]: t })));
              },
            );
          },
        )
        .subscribe();
      return ch;
    });

    channelsRef.current = channels;

    return () => {
      channels.forEach((ch) => supabase.removeChannel(ch));
      channelsRef.current = [];
    };
  }, [queues, profile]);

  function handleSwitch(r: UserRole) {
    switchView(r);
    setShowSwitcher(false);
    router.replace(dashboardForRole(r) as any);
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.header}>
        <ThemedView style={styles.headerRow}>
          <ThemedText type="title">{t('common.appName')}</ThemedText>
          <ThemedView style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
            {switchableRoles.length > 1 && (
              <Pressable style={styles.roleBadge} onPress={() => setShowSwitcher(!showSwitcher)}>
                <ThemedText style={styles.roleBadgeText}>{t('role.operator')} ▽</ThemedText>
              </Pressable>
            )}
          </ThemedView>
        </ThemedView>
        <ThemedText>
          {t('home.welcome')}
          {profile?.first_name ? `, ${profile.first_name}` : ''}!
        </ThemedText>

        {showSwitcher && switchableRoles.length > 1 && (
          <ThemedView type="backgroundSelected" style={styles.switcher}>
            {switchableRoles.map((r) => (
              <Pressable
                key={r}
                style={[
                  styles.switcherItem,
                  r === activeView && { backgroundColor: theme.backgroundSelected },
                ]}
                onPress={() => handleSwitch(r)}
              >
                <ThemedText>
                  {t(`role.${r}`)}
                  {r === activeView ? ' ✓' : ''}
                </ThemedText>
              </Pressable>
            ))}
          </ThemedView>
        )}
      </ThemedView>

      <RefreshableFlatList
        data={queues}
        keyExtractor={(i) => i.id}
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <ThemedView style={styles.center}>
            <ThemedText>{t('home.noQueues')}</ThemedText>
            {pendingCount > 0 && (
              <ThemedText type="small">
                {t('queue.manage.pendingInvites')}: {pendingCount}
              </ThemedText>
            )}
          </ThemedView>
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`${lhref('')}/operator/queues/${item.id}` as any)}>
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="subtitle">{item.name}</ThemedText>
              {item.description && <ThemedText>{item.description}</ThemedText>}
              <ThemedText type="small">
                {t(`queue.modeName.${item.mode}`)} · {t(`queue.statusName.${item.status}`)}
              </ThemedText>
              <ThemedText type="small">{ticketCounts[item.id] ?? 0} tickets</ThemedText>
            </ThemedView>
          </Pressable>
        )}
      />

      {pendingCount > 0 && (
        <Button
          title={`${t('queue.manage.pendingInvites')} (${pendingCount})`}
          onPress={() => router.push(`${lhref('')}/invitations` as any)}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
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
  list: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
});
