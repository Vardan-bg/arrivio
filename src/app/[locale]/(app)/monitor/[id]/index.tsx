import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { WorkspaceHelp } from '@/components/workspace-help';
import { AttendanceMonitorConsole } from '@/components/attendance-monitor-console';
import { RefreshableScrollView } from '@/components/refreshable';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useQueueTicketsRealtime } from '@/hooks/use-queue-tickets-realtime';
import { getQueueById } from '@/lib/api/queues';
import { supabase } from '@/lib/supabase';
import { getQueueAssignments, getOrgAssignments } from '@/lib/api/queue-assignments';
import { VerifyTab, WalkinTab } from '@/components/ticket-monitor-tabs';
import type { Tables } from '@/types/database';
import type { Queue as QueueRow } from '@/types/entities';

type Assignment = Tables<'queue_assignments'>;

export default function MonitorConsoleScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'verify' | 'walkin'>('verify');
  const [walkinKey, setWalkinKey] = useState(0);

  const { tickets } = useQueueTicketsRealtime(
    queue && getQueueModeConfig(queue.mode).staffConsole === 'tickets' ? (id ?? '') : '',
  );

  const waitingCount = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return tickets.filter((t) => {
      if (t.status !== 'waiting') return false;
      // For booking mode, filter by slot_start date
      if (t.slot_start) {
        const ticketDate = new Date(t.slot_start);
        ticketDate.setHours(0, 0, 0, 0);
        return ticketDate.getTime() === today.getTime();
      }
      // For queue mode, filter by created_at/booking_time date
      const created = t.created_at
        ? new Date(t.created_at)
        : t.booking_time
          ? new Date(t.booking_time)
          : new Date();
      created.setHours(0, 0, 0, 0);
      return created.getTime() === today.getTime();
    }).length;
  }, [tickets]);

  const load = useCallback(async () => {
    if (!id) return;
    const q = await getQueueById(id);
    setQueue(q as QueueRow | null);
    if (!q || !getQueueModeConfig(q.mode).assignments) {
      setAssignments([]);
      return;
    }
    const orgId = (q as any)?.organization_id;
    const [queueAsgns, orgAsgns] = await Promise.all([
      getQueueAssignments(id),
      orgId ? getOrgAssignments(orgId) : Promise.resolve([]),
    ]);
    setAssignments([...orgAsgns, ...queueAsgns]);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load().finally(() => setLoading(false));
    }, [load]),
  );

  // Kiosks stay focused all day. Refresh only the scanner policy so owner
  // changes take effect without remounting the console or losing a typed code.
  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      let cancelled = false;
      let timer: ReturnType<typeof setTimeout>;
      const refreshScanner = async () => {
        try {
          const { data } = await supabase
            .from('queues')
            .select('monitor_qr_scanner')
            .eq('id', id)
            .maybeSingle();
          if (!cancelled && data) {
            setQueue((current) =>
              current?.id === id && current.monitor_qr_scanner !== data.monitor_qr_scanner
                ? { ...current, monitor_qr_scanner: data.monitor_qr_scanner }
                : current,
            );
          }
        } catch {
          // Keep the last known policy while offline and retry on the next tick.
        } finally {
          if (!cancelled) timer = setTimeout(refreshScanner, 15_000);
        }
      };
      timer = setTimeout(refreshScanner, 15_000);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }, [id]),
  );

  const { refreshing, onRefresh } = useRefresh(load);

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  if (!queue) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.notFound')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  if (getQueueModeConfig(queue.mode).staffConsole === 'attendance') {
    return (
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ title: `${queue.name ?? ''} — ${t('attendance.staffTitle')}` }} />
        <WorkspaceHelp mode={queue.mode} terminal />
        <AttendanceMonitorConsole
          queueId={id!}
          queueName={queue.name ?? ''}
          scannerEnabled={queue.monitor_qr_scanner === true}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen
        options={{
          title: `${queue.name ?? ''} — ${t('monitor.title')}`,
          headerBackTitle: t('common.back'),
        }}
      />
      <WorkspaceHelp mode={queue.mode} terminal />
      <ThemedView style={styles.header}>
        <ThemedText type="title">{queue.name}</ThemedText>
        {queue.organization_name ? (
          <ThemedText type="small">{queue.organization_name}</ThemedText>
        ) : null}
        <ThemedText type="small">{t('queue.waiting', { count: waitingCount })}</ThemedText>
      </ThemedView>

      <ThemedView style={styles.tabRow}>
        {(['verify', 'walkin'] as const).map((tabKey) => (
          <Pressable
            key={tabKey}
            style={[styles.tab, tab === tabKey && { backgroundColor: theme.backgroundSelected }]}
            onPress={() => {
              if (tab === tabKey && tabKey === 'walkin') setWalkinKey((k) => k + 1);
              setTab(tabKey);
            }}
          >
            <ThemedText>
              {t(`monitor.${tabKey === 'verify' ? 'verifyQr' : 'registerWalkin'}`)}
            </ThemedText>
          </Pressable>
        ))}
      </ThemedView>

      <RefreshableScrollView
        contentContainerStyle={styles.scroll}
        refreshing={refreshing}
        onRefresh={onRefresh}
      >
        {tab === 'verify' && (
          <VerifyTab
            queueId={id!}
            queueName={queue.name ?? ''}
            assignments={assignments}
            scannerEnabled={queue.monitor_qr_scanner === true}
          />
        )}
        {tab === 'walkin' && (
          <WalkinTab
            key={walkinKey}
            queueId={id!}
            queueName={queue.name ?? ''}
            assignments={assignments}
            waitingCount={waitingCount}
            onHome={() => setTab('verify')}
          />
        )}
      </RefreshableScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { padding: Spacing.four, gap: Spacing.one },
  tabRow: { flexDirection: 'row', paddingHorizontal: Spacing.four, gap: Spacing.two },
  tab: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderRadius: 8 },
  scroll: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  tabBody: { gap: Spacing.two },
  statsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  codeCol: { alignItems: 'center', gap: Spacing.two },
  codeDisplay: { flexDirection: 'row', gap: 8 },
  codeDot: {
    width: 48,
    height: 56,
    borderRadius: 8,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  keypad: { flexDirection: 'row', flexWrap: 'wrap', width: 180, justifyContent: 'center' },
  keyTile: {
    width: 56,
    height: 56,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    margin: 2,
  },
  optionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    padding: Spacing.three,
  },
  resultBanner: { padding: Spacing.three, borderRadius: 8 },
});
