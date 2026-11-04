import { parseAppQr } from '@/lib/brand';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { useReceiptPrinter } from '@/hooks/use-receipt-printer';
import type { PrintableTicket } from '@/lib/ticket-printing';
import { QRScanner } from '@/components/qr-scanner';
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
import { registerWalkin, verifyTicket } from '@/lib/api/tickets';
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

function assignmentPath(id: string, items: Assignment[]): string {
  const parts: string[] = [];
  let cur = id;
  while (cur) {
    const a = items.find((x) => x.id === cur);
    if (!a) break;
    parts.unshift(a.name);
    cur = a.parent_id ?? '';
  }
  return parts.join(' → ');
}

function VerifyTab({
  queueId,
  queueName,
  assignments,
  scannerEnabled,
}: {
  queueId: string;
  queueName: string;
  assignments: Assignment[];
  scannerEnabled: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<{
    ok: boolean;
    msg: string;
    ticket?: Tables<'tickets'>;
  } | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  if (!scannerEnabled && showScanner) setShowScanner(false);
  const verifyingRef = useRef(false);
  const printed = useRef(new Set<string>());
  const { print, printing, printError, lastDocument } = useReceiptPrinter(queueId);

  async function confirmTicket(value: string) {
    if (verifyingRef.current) return;
    verifyingRef.current = true;
    setVerifying(true);
    setResult(null);
    try {
      const res = await verifyTicket(queueId, value);
      if (!res.valid || !res.ticket) {
        setResult({
          ok: false,
          msg: res.message === 'Expired' ? t('queue.ticketExpired') : t('queue.verifyFail'),
        });
        return;
      }
      const ticket = res.ticket;
      setResult({ ok: true, msg: t('queue.verifySuccess'), ticket });
      setCode('');
      if (!printed.current.has(ticket.id)) {
        printed.current.add(ticket.id);
        await print(
          {
            queueName,
            number: ticket.ticket_number ?? `#${ticket.position}`,
            service: ticket.assignment_id
              ? assignmentPath(ticket.assignment_id, assignments)
              : undefined,
            issuedAt: ticket.created_at || new Date().toISOString(),
            locale: i18n.language || 'en',
            heading: t('queue.printing.ticketHeading'),
          },
          true,
        );
      }
    } catch {
      setResult({ ok: false, msg: t('queue.verifyFail') });
    } finally {
      verifyingRef.current = false;
      setVerifying(false);
    }
  }

  function pressKey(k: string) {
    if (code.length >= 4) return;
    setCode((prev) => prev + k);
  }

  function pressBack() {
    setCode((prev) => prev.slice(0, -1));
  }

  async function handleVerify() {
    if (code.length < 4) return;
    await confirmTicket(code);
  }

  async function handleScanResult(data: string) {
    setShowScanner(false);
    const match = parseAppQr(data, 'verify');
    if (!match || match.id !== queueId) {
      setResult({ ok: false, msg: t('queue.verifyFail') });
      return;
    }
    await confirmTicket(match.credential);
  }

  return (
    <ThemedView style={styles.tabBody}>
      {scannerEnabled && showScanner && (
        <QRScanner onScan={handleScanResult} onClose={() => setShowScanner(false)} />
      )}
      <ThemedView style={styles.codeCol}>
        <ThemedView style={styles.codeDisplay}>
          {[0, 1, 2, 3].map((i) => (
            <ThemedView
              key={i}
              style={[
                styles.codeDot,
                { borderColor: 'rgba(128,128,128,0.45)' },
                code[i] && { backgroundColor: 'rgba(128,128,128,0.45)' },
              ]}
            >
              <ThemedText style={{ fontSize: 28, fontWeight: '700' }}>{code[i] || ''}</ThemedText>
            </ThemedView>
          ))}
        </ThemedView>
        <ThemedView style={styles.keypad}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k) => (
            <Pressable
              key={k}
              style={[
                styles.keyTile,
                { borderColor: 'rgba(128,128,128,0.45)' },
                k === '' && { borderColor: 'transparent' },
              ]}
              onPress={() => {
                if (k === '⌫') pressBack();
                else if (k) pressKey(k);
              }}
              disabled={k === ''}
            >
              <ThemedText style={{ fontSize: 24, fontWeight: '600' }}>{k}</ThemedText>
            </Pressable>
          ))}
        </ThemedView>
        <Button
          title={verifying ? t('common.loading') : t('queue.verify')}
          onPress={handleVerify}
          loading={verifying}
          disabled={code.length < 4}
        />
        {scannerEnabled && (
          <Button
            title={t('monitor.scanQr')}
            variant="secondary"
            onPress={() => setShowScanner(true)}
          />
        )}
      </ThemedView>

      {printError && (
        <ThemedView>
          <ThemedText accessibilityRole="alert">{printError}</ThemedText>
          {lastDocument && (
            <Button
              title={t('queue.printing.retry')}
              variant="secondary"
              loading={printing}
              onPress={() => print(lastDocument)}
            />
          )}
        </ThemedView>
      )}

      {result && (
        <ThemedView
          style={[styles.resultBanner, { backgroundColor: result.ok ? '#d4edda' : '#f8d7da' }]}
        >
          <ThemedText
            style={{ color: result.ok ? 'green' : 'red', textAlign: 'center', fontWeight: '600' }}
          >
            {result.msg}
          </ThemedText>
          {result.ticket && (
            <ThemedView style={{ marginTop: Spacing.one, gap: Spacing.half }}>
              <ThemedText style={{ textAlign: 'center', fontWeight: '600' }}>
                {result.ticket.ticket_number} — #{result.ticket.position}
              </ThemedText>
              {result.ticket.assignment_id && (
                <ThemedText style={{ textAlign: 'center' }}>
                  {t('queue.service')}:{' '}
                  {result.ticket.assignment_id
                    ? assignmentPath(result.ticket.assignment_id, assignments)
                    : '—'}
                </ThemedText>
              )}
            </ThemedView>
          )}
        </ThemedView>
      )}
    </ThemedView>
  );
}

function WalkinTab({
  queueId,
  queueName,
  assignments,
  waitingCount,
  onHome,
}: {
  queueId: string;
  queueName: string;
  assignments: Assignment[];
  waitingCount: number;
  onHome: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [selectedLeaf, setSelectedLeaf] = useState<Assignment | null>(null);
  const [path, setPath] = useState<Assignment[]>([]);
  const [joining, setJoining] = useState(false);
  const [done, setDone] = useState<PrintableTicket | null>(null);
  const joiningRef = useRef(false);
  const [joinError, setJoinError] = useState(false);
  const { print, printing, printError } = useReceiptPrinter(queueId);

  const currentParent = path.length > 0 ? path[path.length - 1] : null;
  const levelItems = assignments
    .filter((a) => (currentParent ? a.parent_id === currentParent.id : !a.parent_id))
    .sort((a, b) => a.sort_order - b.sort_order);
  const hasChildren = (a: Assignment) => assignments.some((c) => c.parent_id === a.id);

  function handleSelect(a: Assignment) {
    if (hasChildren(a)) {
      setPath((p) => [...p, a]);
      setSelectedLeaf(null);
    } else {
      setSelectedLeaf(selectedLeaf?.id === a.id ? null : a);
    }
  }

  function goBack() {
    setPath((p) => p.slice(0, -1));
    setSelectedLeaf(null);
  }

  async function handleJoin() {
    if (joiningRef.current || (assignments.length > 0 && !selectedLeaf)) return;
    joiningRef.current = true;
    setJoining(true);
    setJoinError(false);
    try {
      const ticket = await registerWalkin(queueId, null, selectedLeaf?.id);
      if (!ticket) {
        setJoinError(true);
        return;
      }
      const receipt: PrintableTicket = {
        queueName,
        number: ticket.ticket_number ?? `#${ticket.position}`,
        service: selectedLeaf ? assignmentPath(selectedLeaf.id, assignments) : undefined,
        issuedAt: ticket.created_at || new Date().toISOString(),
        locale: i18n.language || 'en',
        heading: t('queue.printing.ticketHeading'),
      };
      setDone(receipt);
      setPath([]);
      setSelectedLeaf(null);
      await print(receipt, true);
    } catch {
      setJoinError(true);
    } finally {
      joiningRef.current = false;
      setJoining(false);
    }
  }

  if (done) {
    return (
      <ThemedView style={styles.tabBody}>
        <ThemedText type="title" style={{ textAlign: 'center' }}>
          {t('monitor.joined')}
        </ThemedText>
        <ThemedText type="title" style={{ textAlign: 'center' }}>
          {done.number}
        </ThemedText>
        <ThemedText type="small" style={{ textAlign: 'center' }}>
          {t('monitor.checkedInNow')}
        </ThemedText>
        {printError && <ThemedText accessibilityRole="alert">{printError}</ThemedText>}
        {printError && (
          <Button
            title={t('queue.printing.retry')}
            variant="secondary"
            loading={printing}
            onPress={() => print(done)}
          />
        )}
        <Button title="⌂ Home" onPress={onHome} />
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.tabBody}>
      {joinError && <ThemedText accessibilityRole="alert">{t('common.error')}</ThemedText>}
      <ThemedView style={styles.statsRow}>
        <ThemedText type="small">{t('queue.waiting', { count: waitingCount })}</ThemedText>
        <ThemedText type="small">{t('monitor.estWait', { min: waitingCount * 5 })}</ThemedText>
      </ThemedView>

      {path.length > 0 && (
        <Pressable
          onPress={goBack}
          style={[styles.optionRow, { borderColor: 'rgba(128,128,128,0.45)' }]}
        >
          <ThemedText>← {t('common.back')}</ThemedText>
        </Pressable>
      )}
      {levelItems.map((a) => {
        const isLeaf = !hasChildren(a);
        const selected = selectedLeaf?.id === a.id;
        return (
          <Pressable
            key={a.id}
            style={[
              styles.optionRow,
              { borderColor: 'rgba(128,128,128,0.45)' },
              selected && { backgroundColor: '#e5e7eb' },
            ]}
            onPress={() => handleSelect(a)}
          >
            <ThemedText>{a.name}</ThemedText>
            <ThemedText type="small">{isLeaf ? (selected ? '●' : '○') : '›'}</ThemedText>
          </Pressable>
        );
      })}
      <Button
        title={joining ? t('common.loading') : t('queue.join')}
        onPress={handleJoin}
        loading={joining}
        disabled={assignments.length > 0 && !selectedLeaf}
        fullWidth
      />
    </ThemedView>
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
