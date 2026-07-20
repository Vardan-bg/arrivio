import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { getQueueById } from '@/lib/api/queues';
import { getMyActiveTicket, cancelTicket } from '@/lib/api/tickets';
import { getQueueLiveStats, type QueueLiveStats } from '@/lib/api/browse';
import { getQueueAssignments } from '@/lib/api/queue-assignments';
import type { Tables } from '@/types/database';

type QueueRow = Tables<'queues'> & { organization: { name: string } | null };
type Ticket = Tables<'tickets'>;
type Assignment = Tables<'queue_assignments'>;

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

type DayHours = { enabled?: boolean; start?: string; end?: string };

export default function UserQueueScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [myTicket, setMyTicket] = useState<Ticket | null>(null);
  const [stats, setStats] = useState<QueueLiveStats | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);

  async function handleCancel() {
    if (!myTicket || !id || !user) return;
    setCancelling(true);
    await cancelTicket(myTicket.id);
    setMyTicket(null);
    const liveStats = await getQueueLiveStats(id);
    setStats(liveStats);
    setCancelling(false);
  }

  useFocusEffect(
    useCallback(() => {
      if (!id || !user) return;
      setLoading(true);
      Promise.all([
        getQueueById(id),
        getMyActiveTicket(id, user.id),
        getQueueLiveStats(id),
        getQueueAssignments(id),
      ]).then(([q, ticket, liveStats, asgns]) => {
        setQueue(q as QueueRow | null);
        setMyTicket(ticket as Ticket | null);
        setStats(liveStats);
        setAssignments(asgns);
        setLoading(false);
      });
    }, [id, user])
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  if (!queue) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.notFound')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  const isDisabled = queue.status !== 'active';
  const hours = (queue.working_hours ?? {}) as Record<string, DayHours>;
  const rootAssignments = assignments
    .filter((a) => !a.parent_id)
    .sort((a, b) => a.sort_order - b.sort_order);
  const childrenOf = (parentId: string) =>
    assignments.filter((a) => a.parent_id === parentId).sort((a, b) => a.sort_order - b.sort_order);
  const address = [queue.address, queue.city, queue.country].filter(Boolean).join(', ');

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ title: queue.name }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <ThemedView style={[styles.infoCard, { borderColor: theme.border }]}>
          <ThemedText type="title">{queue.name}</ThemedText>
          {queue.organization?.name && <ThemedText type="smallBold">{queue.organization.name}</ThemedText>}
          {queue.description && <ThemedText>{queue.description}</ThemedText>}
          {address.length > 0 && <ThemedText type="small">{address}</ThemedText>}
          <ThemedText type="small">{t(`queue.modeName.${queue.mode}`)} · {t(`queue.statusName.${queue.status}`)}</ThemedText>
        </ThemedView>

        <ThemedView style={[styles.section, { borderColor: theme.border }]}>
          <ThemedText type="subtitle">{t('queue.workingHours')}</ThemedText>
          {DAY_KEYS.map((day) => {
            const h = hours[day];
            return (
              <ThemedView key={day} style={styles.hourRow}>
                <ThemedText type="small" style={styles.hourDay}>{t(`days.${day}`)}</ThemedText>
                <ThemedText type="small">
                  {h?.enabled ? `${h.start ?? '--:--'} – ${h.end ?? '--:--'}` : t('queue.dayClosed')}
                </ThemedText>
              </ThemedView>
            );
          })}
        </ThemedView>

        {rootAssignments.length > 0 && (
          <ThemedView style={[styles.section, { borderColor: theme.border }]}>
            <ThemedText type="subtitle">{t('queue.services')}</ThemedText>
            {rootAssignments.map((a) => (
              <ThemedView key={a.id} style={{ gap: Spacing.half }}>
                <ThemedText type="smallBold">{a.name}</ThemedText>
                {childrenOf(a.id).map((child) => (
                  <ThemedText key={child.id} type="small" style={{ marginLeft: Spacing.two }}>
                    · {child.name}
                  </ThemedText>
                ))}
              </ThemedView>
            ))}
          </ThemedView>
        )}

        <ThemedView style={styles.statsRow}>
          <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
            <ThemedText type="title">{stats?.waitingCount ?? 0}</ThemedText>
            <ThemedText type="small">{t('queue.currentCount')}</ThemedText>
          </ThemedView>
          <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
            <ThemedText type="title">
              {stats?.estWaitMinutes == null ? '—' : stats.estWaitMinutes === 0 ? '0' : `~${stats.estWaitMinutes}`}
            </ThemedText>
            <ThemedText type="small">{t('queue.estWait')}</ThemedText>
          </ThemedView>
        </ThemedView>

        {myTicket ? (
          <ThemedView style={[styles.myTicketCard, { borderColor: theme.border }]}>
            <ThemedText type="subtitle">{myTicket.ticket_number ?? t('queue.yourTicket')}</ThemedText>
            <ThemedText type="title">#{myTicket.position}</ThemedText>
            {myTicket.slot_start && (
              <ThemedText type="small">
                {new Date(myTicket.slot_start).toLocaleDateString()}{' '}
                {new Date(myTicket.slot_start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </ThemedText>
            )}
            {myTicket.confirmation_code && (
              <ThemedText type="smallBold">
                {t('queue.confirmationCode')}: {myTicket.confirmation_code}
              </ThemedText>
            )}
            <ThemedView
              style={[
                styles.statusBadge,
                myTicket.status === 'pending' && styles.badgePending,
                myTicket.status === 'called' && styles.badgeCalled,
                myTicket.status === 'in_progress' && styles.badgeProgress,
              ]}
            >
              <ThemedText style={styles.statusText}>{t(`queue.ticketStatus.${myTicket.status}`)}</ThemedText>
            </ThemedView>
            {(myTicket.status === 'pending' || myTicket.status === 'called') && (
              <Button
                title={cancelling ? t('common.loading') : t('queue.cancelBooking')}
                variant="danger"
                disabled={cancelling}
                onPress={handleCancel}
              />
            )}
          </ThemedView>
        ) : (
          <ThemedView style={styles.bookCta}>
            <Button
              title={isDisabled ? t('queue.closed') : t('queue.bookNow')}
              fullWidth
              disabled={isDisabled}
              onPress={() => router.push(`/(app)/user/queues/${queue.id}/book` as any)}
            />
          </ThemedView>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  scroll: { padding: Spacing.four, gap: Spacing.three },
  infoCard: { padding: Spacing.three, gap: Spacing.one, borderWidth: 1, borderRadius: Spacing.three },
  section: { padding: Spacing.three, gap: Spacing.two, borderWidth: 1, borderRadius: Spacing.three },
  hourRow: { flexDirection: 'row', justifyContent: 'space-between' },
  hourDay: { fontWeight: '600' },
  statsRow: { flexDirection: 'row', gap: Spacing.three },
  statCard: {
    flex: 1,
    padding: Spacing.three,
    gap: Spacing.half,
    borderWidth: 1,
    borderRadius: Spacing.three,
    alignItems: 'center',
  },
  myTicketCard: {
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.four,
    borderWidth: 1,
    borderRadius: Spacing.three,
  },
  bookCta: { paddingVertical: Spacing.two },
  statusBadge: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.half, borderRadius: 12 },
  statusText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  badgePending: { backgroundColor: '#f59e0b' },
  badgeCalled: { backgroundColor: '#3b82f6' },
  badgeProgress: { backgroundColor: '#8b5cf6' },
});
