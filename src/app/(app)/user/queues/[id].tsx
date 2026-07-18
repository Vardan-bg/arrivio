import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { getQueueById } from '@/lib/api/queues';
import { getMyActiveTicket, joinQueue } from '@/lib/api/tickets';
import type { Tables } from '@/types/database';

type QueueRow = Tables<'queues'> & { organization: { name: string } | null };
type Ticket = Tables<'tickets'>;

export default function UserQueueScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [myTicket, setMyTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!id || !user) return;
      setLoading(true);
      Promise.all([
        getQueueById(id),
        getMyActiveTicket(id, user.id),
      ]).then(([q, ticket]) => {
        setQueue(q as QueueRow | null);
        setMyTicket(ticket as Ticket | null);
        setLoading(false);
      });
    }, [id, user])
  );

  async function handleJoin() {
    if (!id || !user) return;
    setJoining(true);
    const ticket = await joinQueue(id, user.id);
    if (ticket) setMyTicket(ticket);
    setJoining(false);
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

  const isDisabled = queue.status !== 'active';

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ title: queue.name }} />
      <ThemedView style={[styles.infoCard, { borderBottomColor: theme.border }]}>
        <ThemedText type="title">{queue.name}</ThemedText>
        {queue.organization?.name && <ThemedText type="small">{queue.organization.name}</ThemedText>}
        {queue.description && <ThemedText>{queue.description}</ThemedText>}
        <ThemedText type="small">{t(`queue.modeName.${queue.mode}`)} · {t(`queue.statusName.${queue.status}`)}</ThemedText>
        {queue.capacity && <ThemedText type="small">{t('queue.capacity')}: {queue.capacity}</ThemedText>}
      </ThemedView>

      {myTicket ? (
        <ThemedView style={[styles.myTicketCard, { borderColor: theme.border }]}>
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  infoCard: { padding: Spacing.four, gap: Spacing.one, borderBottomWidth: 1 },
  myTicketCard: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.four,
    borderWidth: 1,
    margin: Spacing.four,
    borderRadius: Spacing.three,
  },
  primaryBtn: { backgroundColor: '#333', paddingHorizontal: Spacing.four, paddingVertical: Spacing.two, borderRadius: 8 },
  disabledBtn: { opacity: 0.5 },
  btnText: { color: '#fff', fontWeight: '600' },
  statusBadge: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.half, borderRadius: 12 },
  statusText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  badgePending: { backgroundColor: '#f59e0b' },
  badgeCalled: { backgroundColor: '#3b82f6' },
  badgeProgress: { backgroundColor: '#8b5cf6' },
  badgeDone: { backgroundColor: '#22c55e' },
  badgeCancelled: { backgroundColor: '#6b7280' },
});
