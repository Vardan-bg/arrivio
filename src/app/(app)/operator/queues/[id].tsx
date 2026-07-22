import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { useQueueTicketsRealtime } from '@/hooks/use-queue-tickets-realtime';
import { getQueueById } from '@/lib/api/queues';
import { updateTicketStatus, verifyTicket } from '@/lib/api/tickets';
import { getMyOperatorAssignmentIds } from '@/lib/api/operators';
import { getQueueAssignments } from '@/lib/api/queue-assignments';
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';

type QueueRow = Tables<'queues'> & { organization: { name: string } | null };
type Assignment = Tables<'queue_assignments'>;

type ActionableStatus = 'called' | 'in_progress' | 'completed' | 'cancelled' | 'no_show';

export default function OperatorQueueScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const { tickets, refresh } = useQueueTicketsRealtime(id ?? '');
  const [assignmentNames, setAssignmentNames] = useState<Record<string, string>>({});
  const [myAssignmentIds, setMyAssignmentIds] = useState<string[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [verifyInput, setVerifyInput] = useState('');

  const visibleTickets = useMemo(() => {
    const scoped = myAssignmentIds.length > 0
      ? tickets.filter((tk) => tk.assignment_id == null || myAssignmentIds.includes(tk.assignment_id))
      : [];
    if (showHistory) return scoped;
    return scoped.filter((tk) => tk.status === 'waiting' || tk.status === 'called' || tk.status === 'in_progress');
  }, [tickets, myAssignmentIds, showHistory]);

  const waiting = useMemo(
    () => visibleTickets.filter((t) => t.status === 'waiting'),
    [visibleTickets]
  );
  const nextPending = waiting[0];

  useFocusEffect(
    useCallback(() => {
      if (!id || !profile) return;
      setLoading(true);
      Promise.all([
        getQueueById(id),
        getQueueAssignments(id),
        getMyOperatorAssignmentIds(id, profile.id),
        refresh(),
      ]).then(([q, asgns, myAsgnIds]) => {
        setQueue(q as QueueRow | null);
        setAssignmentNames(Object.fromEntries(asgns.map((a: Assignment) => [a.id, a.name])));
        setMyAssignmentIds(myAsgnIds);
      }).finally(() => setLoading(false));
    }, [id, profile, refresh])
  );

  useEffect(() => {
    if (!id || !profile) return;
    const ch = supabase
      .channel(`op-asgn:${id}:${profile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'operator_assignments', filter: `queue_id=eq.${id}` }, () => {
        getMyOperatorAssignmentIds(id, profile.id).then(setMyAssignmentIds);
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id, profile]);

  async function handleTicketAction(ticketId: string, status: ActionableStatus) {
    if (!id) return;
    await updateTicketStatus(ticketId, status);
  }

  async function handleVerify(ticketId: string) {
    const result = await verifyTicket(ticketId, verifyInput);
    if (result.valid) {
      setVerifyingId(null);
      setVerifyInput('');
    } else {
      setVerifyInput('');
    }
  }

  function handleCallNext() {
    if (nextPending) handleTicketAction(nextPending.id, 'called');
  }

  // Guard handled by operator/_layout; wait for profile before reading role-scoped data
  if (!profile) {
    return (
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ headerShown: false }} />
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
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
      <Stack.Screen options={{ title: queue.name, headerShown: true, headerBackTitle: t('common.back') }} />
      <ThemedView style={[styles.infoCard, { borderBottomColor: theme.border }]}>
        <ThemedText type="title">{queue.name}</ThemedText>
        {queue.organization?.name && <ThemedText type="small">{queue.organization.name}</ThemedText>}
        <ThemedText type="small">{t(`queue.modeName.${queue.mode}`)} · {t(`queue.statusName.${queue.status}`)}</ThemedText>

        {queue.mode === 'queue' && (
          <View style={styles.callNextRow}>
            <ThemedText type="small">{t('queue.waiting', { count: waiting.length })}</ThemedText>
            <Pressable
              style={[styles.callNextBtn, !nextPending && styles.btnDisabled]}
              disabled={!nextPending}
              onPress={handleCallNext}
            >
              <ThemedText style={styles.btnText}>{t('queue.callNext')}</ThemedText>
            </Pressable>
          </View>
        )}
      </ThemedView>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.historyRow}>
          <ThemedText type="small">
            {t('queue.waiting', { count: waiting.length })}
          </ThemedText>
          <Pressable onPress={() => setShowHistory((s) => !s)}>
            <ThemedText type="link">{showHistory ? t('queue.hideHistory') : t('queue.showHistory')}</ThemedText>
          </Pressable>
        </View>
        {myAssignmentIds.length > 0 && (
          <ThemedText type="small" style={styles.filterHint}>
            {t('queue.filteredByServices', {
              names: myAssignmentIds.map((aid) => assignmentNames[aid]).filter(Boolean).join(', '),
            })}
          </ThemedText>
        )}
        {visibleTickets.length === 0 && (
          <ThemedView style={styles.center}>
            <ThemedText>{t('queue.noTickets')}</ThemedText>
            {queue.mode === 'queue' && <ThemedText type="small">{t('queue.shareLinkHint')}</ThemedText>}
          </ThemedView>
        )}
        {visibleTickets.map((item) => (
          <ThemedView key={item.id} style={[styles.ticketCard, { borderColor: theme.border }]}>
            <ThemedView style={styles.ticketRow}>
              <ThemedView>
                <ThemedText type="subtitle">{item.ticket_number ?? t('queue.yourTicket')}</ThemedText>
                {item.position != null && (
                  <ThemedText type="small">{t('queue.positionLabel', { position: item.position })}</ThemedText>
                )}
              </ThemedView>
              <ThemedView
                style={[
                  styles.statusBadge,
                  item.status === 'waiting' && styles.badgePending,
                  item.status === 'called' && styles.badgeCalled,
                  item.status === 'in_progress' && styles.badgeProgress,
                  item.status === 'completed' && styles.badgeDone,
                  item.status === 'cancelled' && styles.badgeCancelled,
                  item.status === 'no_show' && styles.badgeNoShow,
                ]}
              >
                <ThemedText style={styles.statusText}>{t(`queue.ticketStatus.${item.status}`)}</ThemedText>
              </ThemedView>
            </ThemedView>
            {item.assignment_id && assignmentNames[item.assignment_id] && (
              <ThemedText type="smallBold">{assignmentNames[item.assignment_id]}</ThemedText>
            )}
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

            {(item.status === 'waiting' || item.status === 'called') && (
              <ThemedView style={styles.verifyRow}>
                {item.checked_in_at ? (
                  <ThemedText type="small">{t('queue.verifiedAt', { time: new Date(item.checked_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}</ThemedText>
                ) : verifyingId === item.id ? (
                  <ThemedView style={styles.verifyInline}>
                    <TextInput
                      style={[styles.verifyInput, { borderColor: theme.border, color: theme.text }]}
                      value={verifyInput}
                      onChangeText={setVerifyInput}
                      placeholder={t('queue.verifyPlaceholder')}
                      placeholderTextColor="#999"
                      keyboardType="number-pad"
                      maxLength={4}
                    />
                    <Pressable style={styles.smallBtn} onPress={() => handleVerify(item.id)}>
                      <ThemedText style={styles.btnText}>{t('queue.verify')}</ThemedText>
                    </Pressable>
                    <Pressable style={styles.smallBtnNeutral} onPress={() => { setVerifyingId(null); setVerifyInput(''); }}>
                      <ThemedText style={styles.btnText}>{t('common.cancel')}</ThemedText>
                    </Pressable>
                  </ThemedView>
                ) : item.confirmation_code ? (
                  <Pressable style={styles.smallBtn} onPress={() => { setVerifyingId(item.id); setVerifyInput(''); }}>
                    <ThemedText style={styles.btnText}>{t('queue.verify')}</ThemedText>
                  </Pressable>
                ) : null}
              </ThemedView>
            )}

            {item.status === 'waiting' && (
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
                <Pressable style={styles.smallBtnNeutral} onPress={() => handleTicketAction(item.id, 'no_show')}>
                  <ThemedText style={styles.btnText}>{t('queue.noShow')}</ThemedText>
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
                <Pressable style={styles.smallBtnNeutral} onPress={() => handleTicketAction(item.id, 'no_show')}>
                  <ThemedText style={styles.btnText}>{t('queue.noShow')}</ThemedText>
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
  btnDisabled: { opacity: 0.4 },
  ticketCard: { padding: Spacing.three, borderRadius: Spacing.two, gap: Spacing.one, marginHorizontal: Spacing.four, marginTop: Spacing.two, borderWidth: 1 },
  ticketRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ticketActions: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
  btnText: { color: '#fff', fontWeight: '600' },
  smallBtn: { backgroundColor: '#333', paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6 },
  smallBtnDanger: { backgroundColor: '#b91c1c', paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6 },
  smallBtnNeutral: { backgroundColor: '#6b7280', paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 6 },
  verifyRow: { marginTop: Spacing.one },
  verifyInline: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  verifyInput: { borderWidth: 1, borderRadius: 6, paddingHorizontal: Spacing.two, paddingVertical: Spacing.half, fontSize: 16, width: 80, textAlign: 'center' },
  historyRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: Spacing.four, marginTop: Spacing.two },
  filterHint: { paddingHorizontal: Spacing.four, opacity: 0.7 },
  statusBadge: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.half, borderRadius: 12 },
  statusText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  badgePending: { backgroundColor: '#f59e0b' },
  badgeCalled: { backgroundColor: '#3b82f6' },
  badgeProgress: { backgroundColor: '#8b5cf6' },
  badgeDone: { backgroundColor: '#22c55e' },
  badgeCancelled: { backgroundColor: '#6b7280' },
  badgeNoShow: { backgroundColor: '#111827' },
});
