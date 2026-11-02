import { lhref } from '@/lib/i18n/href';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { RefreshableFlatList } from '@/components/refreshable';
import { Spacing, contentColumn } from '@/constants/theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useAuth } from '@/contexts/auth';
import { getMyOperatorQueues } from '@/lib/api/queues';
import { getMyPendingInvitations } from '@/lib/api/invitations';
import { getMyOperatorAssignmentIds } from '@/lib/api/operators';
import { supabase } from '@/lib/supabase';
import type { Queue } from '@/types/entities';

export default function OperatorDashboard() {
  const { t } = useTranslation();
  const { user, profile } = useAuth();
  const [queues, setQueues] = useState<Queue[]>([]);
  const [ticketCounts, setTicketCounts] = useState<Record<string, number>>({});
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);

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
        <ThemedText type="title">{t('common.appName')}</ThemedText>
        <ThemedText>
          {t('home.welcome')}
          {profile?.first_name ? `, ${profile.first_name}` : ''}!
        </ThemedText>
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
  list: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
});

