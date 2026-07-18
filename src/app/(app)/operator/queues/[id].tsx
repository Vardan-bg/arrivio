import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams, router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { getQueueById } from '@/lib/api/queues';
import { getQueueTickets, updateTicketStatus } from '@/lib/api/tickets';
import type { Tables } from '@/types/database';

type QueueRow = Tables<'queues'> & { organization: { name: string } | null };
type Ticket = Tables<'tickets'> & {
  profile?: { first_name: string | null; last_name: string | null } | null;
};

export default function OperatorQueueScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const focused = useRef(false);

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);

  const pending = useMemo(() => tickets.filter((t) => t.status === 'pending'), [tickets]);
  const nextPending = pending[0];

  const fetchData = useCallback(async () => {
    if (!id) return;
    try {
      const [q, t] = await Promise.all([getQueueById(id), getQueueTickets(id)]);
      setQueue(q as QueueRow | null);
      setTickets(t as Ticket[]);
    } catch {
      // data stays empty, loading resolves
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      focused.current = true;
      setLoading(true);
      fetchData();
      return () => { focused.current = false; };
    }, [id, fetchData])
  );

  useEffect(() => {
    const iv = setInterval(() => { if (focused.current && id) fetchData(); }, 10000);
    return () => clearInterval(iv);
  }, [id, fetchData]);

  async function handleTicketAction(ticketId: string, status: 'called' | 'in_progress' | 'completed' | 'cancelled') {
    if (!id) return;
    await updateTicketStatus(ticketId, status);
    const updated = await getQueueTickets(id);
    setTickets(updated);
  }

  function handleCallNext() {
    if (nextPending) handleTicketAction(nextPending.id, 'called');
  }

  async function handleCopyLink() {
    const base = typeof window !== 'undefined' ? `${window.location.protocol}//${window.location.host}` : '';
    const url = `${base}/queues/${id}/operator?email=`;
    await Clipboard.setStringAsync(url);
  }

  // Guard: wait for profile, then check role
  if (!profile) {
    return (
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ headerShown: false }} />
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  if (!profile.is_operator) {
    return (
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ headerShown: false }} />
        <ThemedView style={styles.center}><ThemedText>{t('common.notFound')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ headerShown: false }} />
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  if (!queue) {
    return (
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ headerShown: false }} />
        <ThemedView style={styles.center}><ThemedText>{t('common.notFound')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      <Pressable onPress={() => router.back()} style={[styles.backLink, { borderBottomColor: theme.border }]}>
        <ThemedText type="small">&larr; {t('common.back')}</ThemedText>
      </Pressable>
      <ThemedView style={[styles.infoCard, { borderBottomColor: theme.border }]}>
        <ThemedText type="title">{queue.name}</ThemedText>
        {queue.organization?.name && <ThemedText type="small">{queue.organization.name}</ThemedText>}
        <ThemedText type="small">{t(`queue.modeName.${queue.mode}`)} · {t(`queue.statusName.${queue.status}`)}</ThemedText>

        {queue.mode === 'queue' && (
          <View style={styles.callNextRow}>
            <ThemedText type="small">{t('queue.waiting', { count: pending.length })}</ThemedText>
            <Pressable
              style={[styles.callNextBtn, !nextPending && styles.btnDisabled]}
              disabled={!nextPending}
              onPress={handleCallNext}
            >
              <ThemedText style={styles.btnText}>{t('queue.callNext')}</ThemedText>
            </Pressable>
          </View>
        )}
        <Pressable style={styles.shareBtn} onPress={handleCopyLink}>
          <ThemedText style={styles.btnText}>{t('common.copyLink')}</ThemedText>
        </Pressable>
      </ThemedView>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {tickets.length === 0 && (
          <ThemedView style={styles.center}>
            <ThemedText>{t('queue.noTickets')}</ThemedText>
            {queue.mode === 'queue' && <ThemedText type="small">{t('queue.shareLinkHint')}</ThemedText>}
          </ThemedView>
        )}
        {tickets.map((item) => (
          <ThemedView key={item.id} type="backgroundElement" style={styles.ticketCard}>
            <ThemedView style={styles.ticketRow}>
              {item.position && <ThemedText type="subtitle">#{item.position}</ThemedText>}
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
            {item.slot_start && (
              <ThemedText type="small">
                {new Date(item.slot_start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                {item.slot_end ? ` - ${new Date(item.slot_end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
              </ThemedText>
            )}

            {item.status === 'pending' && (
              <ThemedView style={styles.ticketActions}>
                <Pressable style={styles.smallBtn} onPress={() => handleTicketAction(item.id, 'called')}>
                  <ThemedText style={styles.btnText}>{t('queue.call')}</ThemedText>
                </Pressable>
                <Pressable style={styles.smallBtnDanger} onPress={() => handleTicketAction(item.id, 'cancelled')}>
                  <ThemedText style={styles.btnText}>{t('common.cancel')}</ThemedText>
                </Pressable>
              </ThemedView>
            )}
            {item.status === 'called' && (
              <ThemedView style={styles.ticketActions}>
                <Pressable style={styles.smallBtn} onPress={() => handleTicketAction(item.id, 'in_progress')}>
                  <ThemedText style={styles.btnText}>{t('queue.start')}</ThemedText>
                </Pressable>
                <Pressable style={styles.smallBtnDanger} onPress={() => handleTicketAction(item.id, 'cancelled')}>
                  <ThemedText style={styles.btnText}>{t('common.cancel')}</ThemedText>
                </Pressable>
              </ThemedView>
            )}
            {item.status === 'in_progress' && (
              <ThemedView style={styles.ticketActions}>
                <Pressable style={styles.smallBtn} onPress={() => handleTicketAction(item.id, 'completed')}>
                  <ThemedText style={styles.btnText}>{t('queue.complete')}</ThemedText>
                </Pressable>
              </ThemedView>
            )}
          </ThemedView>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  scrollContent: { paddingBottom: Spacing.four },
  infoCard: { padding: Spacing.four, gap: Spacing.one, borderBottomWidth: 1 },
  callNextRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: Spacing.two },
  callNextBtn: { backgroundColor: '#2563eb', paddingHorizontal: Spacing.four, paddingVertical: Spacing.two, borderRadius: 8 },
  shareBtn: { marginTop: Spacing.two, backgroundColor: '#333', paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6, alignSelf: 'flex-start' },
  btnDisabled: { opacity: 0.4 },
  backLink: { padding: Spacing.three, borderBottomWidth: 1 },
  ticketCard: { padding: Spacing.three, borderRadius: Spacing.two, gap: Spacing.one, marginHorizontal: Spacing.four, marginTop: Spacing.two },
  ticketRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ticketActions: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
  btnText: { color: '#fff', fontWeight: '600' },
  smallBtn: { backgroundColor: '#333', paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6 },
  smallBtnDanger: { backgroundColor: '#b91c1c', paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6 },
  statusBadge: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.half, borderRadius: 12 },
  statusText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  badgePending: { backgroundColor: '#f59e0b' },
  badgeCalled: { backgroundColor: '#3b82f6' },
  badgeProgress: { backgroundColor: '#8b5cf6' },
  badgeDone: { backgroundColor: '#22c55e' },
  badgeCancelled: { backgroundColor: '#6b7280' },
});
