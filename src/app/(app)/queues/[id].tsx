import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { getQueueById, deleteQueue } from '@/lib/api/queues';
import {
  getMyActiveTicket,
  getQueueTickets,
  joinQueue,
  updateTicketStatus,
} from '@/lib/api/tickets';
import type { Tables } from '@/types/database';

type QueueRow = Tables<'queues'> & { organization: { name: string } | null };
type Ticket = Tables<'tickets'> & { profile?: { first_name: string | null; last_name: string | null } | null };

export default function QueueDetailScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, profile, activeView } = useAuth();

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [myTicket, setMyTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!id || !user) return;
      const isStaff = activeView === 'owner' || activeView === 'operator' || profile?.is_queue_owner || profile?.is_operator;
      setLoading(true);
      Promise.all([
        getQueueById(id),
        isStaff ? getQueueTickets(id) : getMyActiveTicket(id, user.id),
      ]).then(([q, ticketsOrTicket]) => {
        setQueue(q as QueueRow | null);
        if (isStaff) {
          setTickets(ticketsOrTicket as Ticket[]);
        } else {
          setMyTicket(ticketsOrTicket as Ticket | null);
        }
        setLoading(false);
      });
    }, [id, user, activeView, profile])
  );

  async function handleJoin() {
    if (!id || !user) return;
    setJoining(true);
    const ticket = await joinQueue(id, user.id);
    if (ticket) setMyTicket(ticket);
    setJoining(false);
  }

  async function handleCallNext() {
    if (!id) return;
    const next = tickets.find((t) => t.status === 'pending');
    if (!next) return;
    await updateTicketStatus(next.id, 'called');
    const updated = await getQueueTickets(id);
    setTickets(updated);
  }

  async function handleTicketAction(ticketId: string, status: 'called' | 'in_progress' | 'completed' | 'cancelled') {
    if (!id) return;
    await updateTicketStatus(ticketId, status);
    const updated = await getQueueTickets(id);
    setTickets(updated);
  }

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

  const isStaff = activeView === 'owner' || activeView === 'operator' || profile?.is_queue_owner || profile?.is_operator;
  const pendingCount = tickets.filter((t) => t.status === 'pending').length;
  const isDisabled = queue.status !== 'active';

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ title: queue.name }} />

      {/* Queue Info */}
      <ThemedView style={[styles.infoCard, { borderBottomColor: theme.border }]}>
        <ThemedText type="title">{queue.name}</ThemedText>
        {queue.organization?.name && <ThemedText type="small">{queue.organization.name}</ThemedText>}
        {queue.description && <ThemedText>{queue.description}</ThemedText>}
        <ThemedText type="small">{t(`queue.modeName.${queue.mode}`)} · {t(`queue.statusName.${queue.status}`)}</ThemedText>
        {queue.capacity && <ThemedText type="small">{t('queue.capacity')}: {queue.capacity}</ThemedText>}
        {pendingCount > 0 && isStaff && <ThemedText type="small">{t('queue.waiting', { count: pendingCount })}</ThemedText>}
      </ThemedView>

      {isStaff ? (
        <>
          {/* Owner/Operator Controls */}
          <ThemedView style={styles.controls}>
            <Pressable
              style={[styles.primaryBtn, isDisabled && styles.disabledBtn]}
              onPress={handleCallNext}
              disabled={isDisabled || pendingCount === 0}
            >
              <ThemedText style={styles.btnText}>{t('queue.callNext')}</ThemedText>
            </Pressable>
            <Pressable
              style={styles.smallBtn}
              onPress={() => router.push(`/queues/${id}/manage`)}
            >
              <ThemedText style={styles.btnText}>{t('queue.manage.title')}</ThemedText>
            </Pressable>
            <Pressable
              style={[styles.smallBtnDanger]}
              onPress={async () => { await deleteQueue(id); router.back(); }}
            >
              <ThemedText style={styles.btnText}>{t('common.delete')}</ThemedText>
            </Pressable>
          </ThemedView>

          {/* Ticket List */}
          <FlatList
            data={tickets}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.list}
            ListEmptyComponent={
              <ThemedView style={styles.center}>
                <ThemedText>{t('queue.noTickets')}</ThemedText>
              </ThemedView>
            }
            renderItem={({ item }) => (
              <ThemedView type="backgroundElement" style={styles.ticketCard}>
                <ThemedView style={styles.ticketRow}>
                  <ThemedText type="subtitle">#{item.position}</ThemedText>
                  <ThemedView
                    style={[
                      styles.statusBadge,
                      item.status === 'pending' && styles.badgePending,
                      item.status === 'called' && styles.badgeCalled,
                      item.status === 'in_progress' && styles.badgeProgress,
                      item.status === 'completed' && styles.badgeDone,
                      item.status === 'cancelled' && styles.badgeCancelled,
                    ]}
                  >
                    <ThemedText style={styles.statusText}>{t(`queue.ticketStatus.${item.status}`)}</ThemedText>
                  </ThemedView>
                </ThemedView>
                {item.profile && (
                  <ThemedText type="small">
                    {item.profile.first_name ?? ''} {item.profile.last_name ?? ''}
                  </ThemedText>
                )}

                {item.status === 'pending' && (
                  <ThemedView style={styles.ticketActions}>
                    <Pressable
                      style={styles.smallBtn}
                      onPress={() => handleTicketAction(item.id, 'called')}
                    >
                      <ThemedText style={styles.btnText}>{t('queue.call')}</ThemedText>
                    </Pressable>
                    <Pressable
                      style={styles.smallBtnDanger}
                      onPress={() => handleTicketAction(item.id, 'cancelled')}
                    >
                      <ThemedText style={styles.btnText}>{t('common.cancel')}</ThemedText>
                    </Pressable>
                  </ThemedView>
                )}
                {item.status === 'called' && (
                  <ThemedView style={styles.ticketActions}>
                    <Pressable
                      style={styles.smallBtn}
                      onPress={() => handleTicketAction(item.id, 'in_progress')}
                    >
                      <ThemedText style={styles.btnText}>{t('queue.start')}</ThemedText>
                    </Pressable>
                    <Pressable
                      style={styles.smallBtnDanger}
                      onPress={() => handleTicketAction(item.id, 'cancelled')}
                    >
                      <ThemedText style={styles.btnText}>{t('common.cancel')}</ThemedText>
                    </Pressable>
                  </ThemedView>
                )}
                {item.status === 'in_progress' && (
                  <ThemedView style={styles.ticketActions}>
                    <Pressable
                      style={styles.smallBtn}
                      onPress={() => handleTicketAction(item.id, 'completed')}
                    >
                      <ThemedText style={styles.btnText}>{t('queue.complete')}</ThemedText>
                    </Pressable>
                  </ThemedView>
                )}
              </ThemedView>
            )}
          />
        </>
      ) : (
        <>
          {/* User View */}
          {myTicket ? (
            <ThemedView style={styles.myTicketCard}>
              <ThemedText type="subtitle">{t('queue.yourPosition')}</ThemedText>
              <ThemedText type="title">#{myTicket.position}</ThemedText>
              <ThemedView
                style={[
                  styles.statusBadge,
                  myTicket.status === 'pending' && styles.badgePending,
                  myTicket.status === 'called' && styles.badgeCalled,
                  myTicket.status === 'in_progress' && styles.badgeProgress,
                  myTicket.status === 'completed' && styles.badgeDone,
                  myTicket.status === 'cancelled' && styles.badgeCancelled,
                ]}
              >
                <ThemedText style={styles.statusText}>{t(`queue.ticketStatus.${myTicket.status}`)}</ThemedText>
              </ThemedView>
            </ThemedView>
          ) : (
            <ThemedView style={styles.center}>
              <Pressable
                style={[styles.primaryBtn, (joining || isDisabled) && styles.disabledBtn]}
                onPress={handleJoin}
                disabled={joining || isDisabled}
              >
                <ThemedText style={styles.btnText}>
                  {joining ? t('common.loading') : isDisabled ? t('queue.closed') : t('queue.join')}
                </ThemedText>
              </Pressable>
            </ThemedView>
          )}
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  list: { padding: Spacing.four, gap: Spacing.two },
  infoCard: { padding: Spacing.four, gap: Spacing.one, borderBottomWidth: 1 },
  controls: { padding: Spacing.four, flexDirection: 'row', gap: Spacing.two },
  primaryBtn: {
    backgroundColor: '#333',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: 8,
  },
  btnText: { color: '#fff', fontWeight: '600' },
  disabledBtn: { opacity: 0.5 },
  ticketCard: { padding: Spacing.three, borderRadius: Spacing.two, gap: Spacing.one },
  ticketRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ticketActions: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
  smallBtn: { backgroundColor: '#333', paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6 },
  smallBtnDanger: { backgroundColor: '#b91c1c', paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6 },
  statusBadge: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.half, borderRadius: 12 },
  statusText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  badgePending: { backgroundColor: '#f59e0b' },
  badgeCalled: { backgroundColor: '#3b82f6' },
  badgeProgress: { backgroundColor: '#8b5cf6' },
  badgeDone: { backgroundColor: '#22c55e' },
  badgeCancelled: { backgroundColor: '#6b7280' },
  myTicketCard: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.four,
  },
});
