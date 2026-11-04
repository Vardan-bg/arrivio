import { parseAppQr } from '@/lib/brand';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { OperatorShiftControls } from '@/components/operator-shift-controls';
import { ApiError } from '@/lib/api-client';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { WorkspaceHelp } from '@/components/workspace-help';
import { AttendanceStaffConsole } from '@/components/attendance-staff-console';
import { QRScanner } from '@/components/qr-scanner';
import { RefreshableScrollView } from '@/components/refreshable';
import { RecordGrid } from '@/components/record-grid';
import { ViewModeToggle } from '@/components/view-mode-toggle';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useAuth } from '@/contexts/auth';
import { useQueueTicketsRealtime } from '@/hooks/use-queue-tickets-realtime';
import { useQueueRealtimeSignal } from '@/hooks/use-queue-realtime';
import { useRecordsView } from '@/hooks/use-records-view';
import { getQueueById } from '@/lib/api/queues';
import { redirectTicket, updateTicketStatus } from '@/lib/api/tickets';
import { getMyOperatorWorkScope, getQueueOperators } from '@/lib/api/operators';
import { getQueueAssignments } from '@/lib/api/queue-assignments';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { isOperatorVisibleTicket } from '@/lib/operator-ticket-filter';
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';
import type { QueueOperator } from '@/lib/api/operators';
import type { Queue as QueueRow } from '@/types/entities';

type Assignment = Tables<'queue_assignments'>;

const HISTORY_STATUSES = ['completed', 'cancelled', 'no_show'];
const ACTIVE_STATUSES = ['waiting', 'called', 'in_progress'];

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
  const [servingTicketIds, setServingTicketIds] = useState<string[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [ticketView, setTicketView] = useRecordsView('recordsView.operatorTickets');
  const [operators, setOperators] = useState<QueueOperator[]>([]);
  const [redirectTarget, setRedirectTarget] = useState<string | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [canServe, setCanServe] = useState(false);
  const [shiftRevision, setShiftRevision] = useState(0);
  const shiftRefresh = useMemo(() => [tickets, shiftRevision], [tickets, shiftRevision]);
  const [loading, setLoading] = useState(true);

  const visibleTickets = useMemo(() => {
    const scoped = tickets.filter(
      (tk) =>
        servingTicketIds.includes(tk.id) ||
        (myAssignmentIds.length > 0 &&
          (tk.assignment_id == null || myAssignmentIds.includes(tk.assignment_id))),
    );
    const filtered = scoped.filter((tk) =>
      showHistory ? HISTORY_STATUSES.includes(tk.status) : ACTIVE_STATUSES.includes(tk.status),
    );

    return filtered.filter((tk) => isOperatorVisibleTicket(tk, { showHistory }));
  }, [tickets, myAssignmentIds, servingTicketIds, showHistory]);

  const waiting = useMemo(
    () => visibleTickets.filter((t) => t.status === 'waiting'),
    [visibleTickets],
  );
  const nextPending = waiting[0];

  const load = useCallback(async () => {
    if (!id || !profile) return;
    const q = await getQueueById(id);
    setQueue(q as QueueRow | null);
    const orgId = q?.organization_id ?? undefined;
    const [asgns, workScope, , ops] = await Promise.all([
      getQueueAssignments(id),
      getMyOperatorWorkScope(id, orgId),
      refresh(),
      getQueueOperators(id, orgId),
    ]);
    const asgnMap = Object.fromEntries(asgns.map((a: Assignment) => [a.id, a]));
    setAssignmentNames(
      Object.fromEntries(
        asgns.map((a: Assignment) => {
          const parts = [a.name];
          let pid = a.parent_id;
          while (pid) {
            const p = asgnMap[pid];
            if (!p) break;
            parts.unshift(p.name);
            pid = p.parent_id;
          }
          return [a.id, parts.join(' → ')];
        }),
      ),
    );
    setMyAssignmentIds(workScope.assignmentIds);
    setServingTicketIds(workScope.servingTicketIds);
    setOperators(ops.filter((op) => op.operator_id !== profile.id && op.assignments.length > 0));
  }, [id, profile, refresh]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load().finally(() => setLoading(false));
    }, [load]),
  );

  const { refreshing, onRefresh } = useRefresh(load);
  useQueueRealtimeSignal(id ?? '', (kind) => {
    if (kind === 'shift' || kind === 'reconnect') setShiftRevision((value) => value + 1);
    if (id && profile)
      void getMyOperatorWorkScope(id, queue?.organization_id ?? undefined)
        .then((scope) => {
          setMyAssignmentIds(scope.assignmentIds);
          setServingTicketIds(scope.servingTicketIds);
        })
        .catch(() => {
          /* Retain the last known scope until refresh/reconnect. */
        });
  });

  useEffect(() => {
    if (!id || !profile) return;
    const ch = supabase
      .channel(`op-asgn:${id}:${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'operator_assignments',
          filter: `operator_id=eq.${profile.id}`,
        },
        () => {
          void load();
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [id, profile, load]);

  function serviceError(error: unknown) {
    return error instanceof ApiError &&
      ['shift_required', 'shift_paused'].includes(error.code ?? '')
      ? t('operations.shift.required')
      : t('operations.shift.serviceFailed');
  }

  async function handleTicketAction(ticketId: string, status: ActionableStatus) {
    if (!id) return;
    setScanMsg(null);
    if ((status === 'called' || status === 'in_progress') && !canServe) {
      setScanMsg(t('operations.shift.required'));
      return;
    }
    try {
      await updateTicketStatus(ticketId, status);
    } catch (error) {
      setScanMsg(serviceError(error));
    }
  }

  async function handleRedirect(ticketId: string, targetOpId: string) {
    setRedirectTarget(null);
    if (!id) return;
    const target = operators.find((o) => o.operator_id === targetOpId);
    if (!target || target.assignments.length === 0) return;
    try {
      await redirectTicket(ticketId, target.assignments[0].id);
    } catch {
      // The realtime ticket signal refetches the list either way.
    }
  }

  async function handleScan(data: string) {
    setShowScanner(false);
    setScanMsg(null);
    const match = parseAppQr(data, 'verify');
    if (!match || match.id !== id) {
      setScanMsg(t('queue.verifyFail'));
      return;
    }
    const code = match.credential;
    const { data: ticket } = await supabase
      .from('tickets')
      .select('id')
      .eq('queue_id', id)
      .eq('confirmation_code', code)
      .in('status', ['waiting', 'called', 'in_progress'])
      .maybeSingle();
    if (!ticket) {
      setScanMsg(t('queue.verifyFail'));
      return;
    }
    try {
      await updateTicketStatus(ticket.id, 'in_progress');
      setScanMsg(t('queue.verifySuccess'));
    } catch (error) {
      setScanMsg(serviceError(error));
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
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ headerShown: false }} />
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  if (!queue) {
    return (
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ headerShown: false }} />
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
        <WorkspaceHelp mode={queue.mode} queueId={id} isOwner={profile?.id === queue.owner_id} />
        <AttendanceStaffConsole queueId={id!} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.container}>
      <Stack.Screen
        options={{
          title: queue.name ?? '',
          headerShown: true,
          headerBackTitle: t('common.back'),
        }}
      />
      <ThemedView style={[styles.infoCard, { borderBottomColor: theme.border }]}>
        <ThemedText type="title">{queue.name}</ThemedText>
        {queue.organization_name && <ThemedText type="small">{queue.organization_name}</ThemedText>}
        <ThemedText type="small">
          {t(`queue.modeName.${queue.mode}`)} · {t(`queue.statusName.${queue.status}`)}
        </ThemedText>

        <OperatorShiftControls
          queueId={id!}
          refreshKey={shiftRefresh}
          onAvailabilityChange={setCanServe}
        />
        {queue.mode === 'queue' && (
          <View style={styles.callNextRow}>
            <ThemedText type="small">{t('queue.waiting', { count: waiting.length })}</ThemedText>
            <Pressable
              disabled={!canServe}
              accessibilityState={{ disabled: !canServe }}
              style={[styles.callNextBtn, !canServe && { opacity: 0.4 }]}
              onPress={handleCallNext}
            >
              <ThemedText style={styles.btnText}>{t('queue.callNext')}</ThemedText>
            </Pressable>
          </View>
        )}
        <Pressable style={styles.scanBtn} onPress={() => setShowScanner(true)}>
          <ThemedText style={styles.btnText}>{t('monitor.scanQr')}</ThemedText>
        </Pressable>
      </ThemedView>

      {showScanner && <QRScanner onScan={handleScan} onClose={() => setShowScanner(false)} />}
      {scanMsg && (
        <ThemedView
          style={{
            padding: Spacing.two,
            marginHorizontal: Spacing.four,
            backgroundColor: scanMsg === t('queue.verifySuccess') ? '#d4edda' : '#f8d7da',
            borderRadius: 8,
          }}
        >
          <ThemedText
            style={{
              color: scanMsg === t('queue.verifySuccess') ? 'green' : 'red',
              textAlign: 'center',
              fontWeight: '600',
            }}
          >
            {scanMsg}
          </ThemedText>
        </ThemedView>
      )}
      <WorkspaceHelp
        mode={queue?.mode}
        queueId={id}
        isOwner={!!profile && profile.id === queue?.owner_id}
      />
      <RefreshableScrollView
        contentContainerStyle={styles.scrollContent}
        refreshing={refreshing}
        onRefresh={onRefresh}
      >
        <View style={styles.historyRow}>
          <ThemedText type="small">{t('queue.waiting', { count: waiting.length })}</ThemedText>
          <View style={styles.historyActions}>
            <ViewModeToggle value={ticketView} onChange={setTicketView} />
            <Pressable onPress={() => setShowHistory((s) => !s)}>
              <ThemedText type="link">
                {showHistory ? t('queue.showQueue') : t('queue.showHistory')}
              </ThemedText>
            </Pressable>
          </View>
        </View>
        {myAssignmentIds.length > 0 && (
          <ThemedText type="small" style={styles.filterHint}>
            {t('queue.filteredByServices', {
              names: myAssignmentIds
                .map((aid) => assignmentNames[aid])
                .filter(Boolean)
                .join(', '),
            })}
          </ThemedText>
        )}
        {visibleTickets.length === 0 && (
          <ThemedView style={styles.center}>
            <ThemedText>{t('queue.noTickets')}</ThemedText>
            {queue.mode === 'queue' && (
              <ThemedText type="small">{t('queue.shareLinkHint')}</ThemedText>
            )}
          </ThemedView>
        )}
        <View style={styles.gridWrap}>
          <RecordGrid view={ticketView} minItemWidth={280} gap={Spacing.two}>
            {visibleTickets.map((item) => (
              <ThemedView key={item.id} style={[styles.ticketCard, { borderColor: theme.border }]}>
                <ThemedView style={styles.ticketRow}>
                  <ThemedView>
                    <ThemedText type="subtitle">
                      {item.ticket_number ??
                        (item.checked_in_at && !item.profile?.first_name && !item.profile?.last_name
                          ? t('queue.walkIn')
                          : t('queue.yourTicket'))}
                    </ThemedText>
                    {item.position != null && (
                      <ThemedText type="small">
                        {t('queue.positionLabel', { position: item.position })}
                      </ThemedText>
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
                    <ThemedText style={styles.statusText}>
                      {t(`queue.ticketStatus.${item.status}`)}
                    </ThemedText>
                  </ThemedView>
                </ThemedView>
                {item.status === 'waiting' && !item.checked_in_at && (
                  <ThemedText type="small" style={{ color: '#dc2626' }}>
                    {t('queue.notCheckedIn')}
                  </ThemedText>
                )}
                {item.checked_in_at && (
                  <ThemedText type="small" style={{ color: '#16a34a' }}>
                    {t('queue.checkedIn')}{' '}
                    {new Date(item.checked_in_at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </ThemedText>
                )}
                {item.assignment_id && assignmentNames[item.assignment_id] && (
                  <ThemedText type="smallBold">{assignmentNames[item.assignment_id]}</ThemedText>
                )}
                {item.user_id === null ? (
                  <ThemedText type="small">{t('queue.deletedUser')}</ThemedText>
                ) : (
                  item.profile && (
                    <ThemedText type="small">
                      {item.profile.first_name ?? ''} {item.profile.last_name ?? ''}
                    </ThemedText>
                  )
                )}
                {item.slot_start && (
                  <ThemedText type="small">
                    {new Date(item.slot_start).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    {item.slot_end
                      ? ` - ${new Date(item.slot_end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                      : ''}
                  </ThemedText>
                )}

                {item.status === 'waiting' && (
                  <ThemedView style={styles.ticketActions}>
                    <Pressable
                      disabled={!canServe}
                      accessibilityState={{ disabled: !canServe }}
                      style={[styles.smallBtn, !canServe && { opacity: 0.4 }]}
                      onPress={() => handleTicketAction(item.id, 'called')}
                    >
                      <ThemedText style={styles.btnText}>{t('queue.call')}</ThemedText>
                    </Pressable>
                    {operators.length > 0 && (
                      <Pressable
                        style={styles.smallBtnNeutral}
                        onPress={() =>
                          setRedirectTarget(redirectTarget === item.id ? null : item.id)
                        }
                      >
                        <ThemedText style={styles.btnText}>{t('queue.redirect')}</ThemedText>
                      </Pressable>
                    )}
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
                      disabled={!canServe}
                      accessibilityState={{ disabled: !canServe }}
                      style={[styles.smallBtn, !canServe && { opacity: 0.4 }]}
                      onPress={() => handleTicketAction(item.id, 'called')}
                    >
                      <ThemedText style={styles.btnText}>{t('queue.call')}</ThemedText>
                    </Pressable>
                    <Pressable
                      disabled={!canServe}
                      accessibilityState={{ disabled: !canServe }}
                      style={[styles.smallBtn, !canServe && { opacity: 0.4 }]}
                      onPress={() => handleTicketAction(item.id, 'in_progress')}
                    >
                      <ThemedText style={styles.btnText}>{t('queue.start')}</ThemedText>
                    </Pressable>
                    {operators.length > 0 && (
                      <Pressable
                        style={styles.smallBtnNeutral}
                        onPress={() =>
                          setRedirectTarget(redirectTarget === item.id ? null : item.id)
                        }
                      >
                        <ThemedText style={styles.btnText}>{t('queue.redirect')}</ThemedText>
                      </Pressable>
                    )}
                    <Pressable
                      style={styles.smallBtnNeutral}
                      onPress={() => handleTicketAction(item.id, 'no_show')}
                    >
                      <ThemedText style={styles.btnText}>{t('queue.noShow')}</ThemedText>
                    </Pressable>
                    <Pressable
                      style={styles.smallBtnDanger}
                      onPress={() => handleTicketAction(item.id, 'cancelled')}
                    >
                      <ThemedText style={styles.btnText}>{t('common.cancel')}</ThemedText>
                    </Pressable>
                  </ThemedView>
                )}
                {redirectTarget === item.id && operators.length > 0 && (
                  <ThemedView style={styles.redirectPicker}>
                    <ThemedText type="small" style={styles.redirectLabel}>
                      {t('queue.redirectTo')}
                    </ThemedText>
                    {operators.map((op) => (
                      <Pressable
                        key={op.operator_id}
                        style={styles.redirectOpBtn}
                        onPress={() => handleRedirect(item.id, op.operator_id)}
                      >
                        <ThemedText style={styles.btnText}>
                          {op.profile?.first_name ?? ''} {op.profile?.last_name ?? ''}
                        </ThemedText>
                      </Pressable>
                    ))}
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
                    {operators.length > 0 && (
                      <Pressable
                        style={styles.smallBtnNeutral}
                        onPress={() =>
                          setRedirectTarget(redirectTarget === item.id ? null : item.id)
                        }
                      >
                        <ThemedText style={styles.btnText}>{t('queue.redirect')}</ThemedText>
                      </Pressable>
                    )}
                  </ThemedView>
                )}
              </ThemedView>
            ))}
          </RecordGrid>
        </View>
      </RefreshableScrollView>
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
  scrollContent: { paddingBottom: Spacing.four, ...contentColumn() },
  gridWrap: { paddingHorizontal: Spacing.four, marginTop: Spacing.two },
  infoCard: { padding: Spacing.four, gap: Spacing.one, borderBottomWidth: 1 },
  callNextRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Spacing.two,
  },
  callNextBtn: {
    backgroundColor: '#2563eb',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: 8,
  },
  btnDisabled: { opacity: 0.4 },
  ticketCard: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
    gap: Spacing.one,
    borderWidth: 1,
  },
  ticketRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ticketActions: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
  btnText: { color: '#fff', fontWeight: '600' },
  smallBtn: {
    backgroundColor: '#333',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 6,
  },
  smallBtnDanger: {
    backgroundColor: '#b91c1c',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 6,
  },
  smallBtnNeutral: {
    backgroundColor: '#6b7280',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 6,
  },
  redirectPicker: { marginTop: Spacing.one, gap: Spacing.one },
  redirectLabel: { opacity: 0.6, marginBottom: Spacing.half },
  redirectOpBtn: {
    backgroundColor: '#475569',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  verifyRow: { marginTop: Spacing.one },
  verifyInline: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  verifyInput: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    fontSize: 16,
    width: 80,
    textAlign: 'center',
  },
  scanBtn: {
    backgroundColor: '#2563eb',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginTop: Spacing.one,
  },
  historyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    marginTop: Spacing.two,
  },
  historyActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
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
