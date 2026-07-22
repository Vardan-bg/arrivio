import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { useQueueTicketsRealtime } from '@/hooks/use-queue-tickets-realtime';
import { getQueueById } from '@/lib/api/queues';
import { cancelTicket } from '@/lib/api/tickets';
import { getQueueAssignments } from '@/lib/api/queue-assignments';
import { buildQrPayload } from '@/lib/verification';
import type { Tables } from '@/types/database';
import QRCode from 'qrcode';

type QueueRow = Tables<'queues'> & { organization: { name: string } | null };
type Assignment = Tables<'queue_assignments'>;

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const ACTIVE_STATUSES = ['waiting', 'called', 'in_progress'];

type DayHours = { enabled?: boolean; start?: string; end?: string };

function computeStats(tickets: { status: string; service_start_time?: string | null; completion_time?: string | null }[]) {
  const waitingCount = tickets.filter((t) => t.status === 'waiting' || t.status === 'called').length;
  const completed = tickets.filter((t) => t.status === 'completed' && t.service_start_time && t.completion_time);
  let avgMin = 10;
  if (completed.length > 0) {
    const durations = completed
      .map((t) => (new Date(t.completion_time!).getTime() - new Date(t.service_start_time!).getTime()) / 60000)
      .filter((d) => d > 0 && d < 240);
    if (durations.length > 0) avgMin = durations.reduce((a, b) => a + b, 0) / durations.length;
  }
  return {
    waitingCount,
    estWaitMinutes: waitingCount > 0 ? Math.round(waitingCount * avgMin) : 0,
  };
}

export default function UserQueueScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();

  const { tickets, loading: ticketsLoading } = useQueueTicketsRealtime(id ?? '');
  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [qrDataUri, setQrDataUri] = useState<string | null>(null);

  const myTicket = useMemo(
    () => tickets.find((t) => t.user_id === user?.id && ACTIVE_STATUSES.includes(t.status)) ?? null,
    [tickets, user?.id],
  );

  const stats = useMemo(() => computeStats(tickets), [tickets]);

  useEffect(() => {
    if (!myTicket || !myTicket.confirmation_code) { setQrDataUri(null); return; }
    const payload = buildQrPayload(myTicket.id, myTicket.queue_id, myTicket.confirmation_code);
    QRCode.toDataURL(payload, { width: 200, margin: 1 }).then(setQrDataUri).catch(() => setQrDataUri(null));
  }, [myTicket]);

  async function handleCancel() {
    if (!myTicket) return;
    setCancelling(true);
    await cancelTicket(myTicket.id);
    setCancelling(false);
  }

  useFocusEffect(
    useCallback(() => {
      if (!id || !user) return;
      setPageLoading(true);
      Promise.all([getQueueById(id), getQueueAssignments(id)]).then(([q, asgns]) => {
        setQueue(q as QueueRow | null);
        setAssignments(asgns);
        setPageLoading(false);
      });
    }, [id, user]),
  );

  if (pageLoading && ticketsLoading) {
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
            <ThemedText type="title">{stats.waitingCount}</ThemedText>
            <ThemedText type="small">{t('queue.currentCount')}</ThemedText>
          </ThemedView>
          <ThemedView style={[styles.statCard, { borderColor: theme.border }]}>
            <ThemedText type="title">
              {stats.estWaitMinutes === 0 ? '0' : `~${stats.estWaitMinutes}`}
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
            {qrDataUri && (
              <Image source={{ uri: qrDataUri }} style={{ width: 160, height: 160 }} />
            )}
            <ThemedView
              style={[
                styles.statusBadge,
                myTicket.status === 'waiting' && styles.badgePending,
                myTicket.status === 'called' && styles.badgeCalled,
                myTicket.status === 'in_progress' && styles.badgeProgress,
              ]}
            >
              <ThemedText style={styles.statusText}>{t(`queue.ticketStatus.${myTicket.status}`)}</ThemedText>
            </ThemedView>
            {(myTicket.status === 'waiting' || myTicket.status === 'called') && (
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
