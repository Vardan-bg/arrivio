import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { QRScanner } from '@/components/qr-scanner';
import { useReceiptPrinter } from '@/hooks/use-receipt-printer';
import { useTheme } from '@/hooks/use-theme';
import { parseAppQr } from '@/lib/brand';
import { registerWalkin, verifyTicket } from '@/lib/api/tickets';
import type { PrintableTicket } from '@/lib/ticket-printing';
import { Spacing, contentColumn } from '@/constants/theme';
import type { Tables } from '@/types/database';
export type Assignment = Pick<
  Tables<'queue_assignments'>,
  'id' | 'name' | 'parent_id' | 'sort_order'
>;
export type TerminalTicket = Pick<
  Tables<'tickets'>,
  'id' | 'ticket_number' | 'position' | 'assignment_id' | 'created_at'
> & { duplicate?: boolean };
export type TerminalTransport = {
  verify: (value: string) => Promise<{ valid: boolean; ticket?: TerminalTicket; message?: string }>;
  walkin: (serviceId?: string) => Promise<TerminalTicket | null>;
  canAutoPrint: () => Promise<boolean>;
  errorMessage?: (cause: unknown) => string;
};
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

export function VerifyTab({
  queueId,
  queueName,
  assignments,
  scannerEnabled,
  transport,
}: {
  queueId: string;
  queueName: string;
  assignments: Assignment[];
  scannerEnabled: boolean;
  transport?: TerminalTransport;
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const keySize = Math.max(56, Math.min(96, Math.floor((width - 120) / 3)));
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<{
    ok: boolean;
    msg: string;
    ticket?: TerminalTicket;
  } | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  if (!scannerEnabled && showScanner) setShowScanner(false);
  const verifyingRef = useRef(false);
  const printed = useRef(new Set<string>());
  const { print, printing, printError, lastDocument } = useReceiptPrinter(
    queueId,
    transport?.canAutoPrint,
  );

  async function confirmTicket(value: string) {
    if (verifyingRef.current) return;
    verifyingRef.current = true;
    setVerifying(true);
    setResult(null);
    try {
      const res = await (transport ? transport.verify(value) : verifyTicket(queueId, value));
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
                { width: Math.min(52, (width - 120) / 4) },
                { borderColor: theme.buttonBorder },
                code[i] && { backgroundColor: 'rgba(128,128,128,0.45)' },
              ]}
            >
              <ThemedText style={{ fontSize: 28, fontWeight: '700' }}>{code[i] || ''}</ThemedText>
            </ThemedView>
          ))}
        </ThemedView>
        <ThemedView style={[styles.keypad, { width: (keySize + 8) * 3 }]}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k) => (
            <Pressable
              key={k}
              accessibilityRole="button"
              accessibilityLabel={k || undefined}
              style={({ pressed }) => [
                styles.keyTile,
                {
                  width: keySize,
                  backgroundColor: pressed ? theme.buttonPressedBackground : 'transparent',
                },
                { borderColor: theme.buttonBorder },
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
          style={styles.touchAction}
          textStyle={styles.actionText}
          fullWidth
          title={verifying ? t('common.loading') : t('queue.verify')}
          onPress={handleVerify}
          loading={verifying}
          disabled={code.length < 4}
        />
        {scannerEnabled && (
          <Button
            style={styles.touchAction}
            fullWidth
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
              style={styles.touchAction}
              title={t(printError ? 'queue.printing.retry' : 'launch.print.reprint')}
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

export function WalkinTab({
  queueId,
  queueName,
  assignments,
  waitingCount,
  onHome,
  transport,
}: {
  queueId: string;
  queueName: string;
  assignments: Assignment[];
  waitingCount: number;
  onHome: () => void;
  transport?: TerminalTransport;
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const [selectedLeaf, setSelectedLeaf] = useState<Assignment | null>(null);
  const [path, setPath] = useState<Assignment[]>([]);
  const [joining, setJoining] = useState(false);
  const [done, setDone] = useState<PrintableTicket | null>(null);
  const [printSkipped, setPrintSkipped] = useState(false);
  const joiningRef = useRef(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const { print, printing, printError } = useReceiptPrinter(queueId, transport?.canAutoPrint);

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
    setJoinError(null);
    try {
      const ticket = await (transport
        ? transport.walkin(selectedLeaf?.id)
        : registerWalkin(queueId, null, selectedLeaf?.id));
      if (!ticket) {
        setJoinError(t('common.error'));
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
      if (!('duplicate' in ticket && ticket.duplicate))
        setPrintSkipped((await print(receipt, true)) === 'disabled');
    } catch (cause) {
      setJoinError(transport?.errorMessage?.(cause) ?? t('common.error'));
    } finally {
      joiningRef.current = false;
      setJoining(false);
    }
  }

  if (done) {
    return (
      <ThemedView style={styles.tabBody}>
        <ThemedText type="subtitle" style={{ textAlign: 'center' }}>
          {t('monitor.joined')}
        </ThemedText>
        <ThemedText type="title" style={styles.ticketNumber}>
          {done.number}
        </ThemedText>
        <ThemedText type="small" style={{ textAlign: 'center' }}>
          {t('monitor.checkedInNow')}
        </ThemedText>
        {printSkipped ? <ThemedText>{t('launch.print.automaticDisabled')}</ThemedText> : null}
        {printError && <ThemedText accessibilityRole="alert">{printError}</ThemedText>}
        {(printError || printSkipped) && (
          <Button
            style={styles.touchAction}
            title={t(printError ? 'queue.printing.retry' : 'launch.print.reprint')}
            variant="secondary"
            loading={printing}
            onPress={() => print(done)}
          />
        )}
        <Button style={styles.touchAction} title="⌂ Home" onPress={onHome} />
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.tabBody}>
      {joinError && <ThemedText accessibilityRole="alert">{joinError}</ThemedText>}
      <ThemedView style={styles.statsRow}>
        <ThemedText type="small">{t('queue.waiting', { count: waitingCount })}</ThemedText>
        <ThemedText type="small">{t('monitor.estWait', { min: waitingCount * 5 })}</ThemedText>
      </ThemedView>

      {path.length > 0 && (
        <Pressable
          accessibilityRole="button"
          onPress={goBack}
          style={[styles.optionRow, { borderColor: theme.buttonBorder }]}
        >
          <ThemedText>← {t('common.back')}</ThemedText>
        </Pressable>
      )}
      {assignments.length > 0 ? (
        <ThemedText style={{fontSize:18,lineHeight:26,fontWeight:'600'}}>{currentParent?.name ?? t('monitor.chooseService')}</ThemedText>
      ) : null}
      {levelItems.map((a) => {
        const isLeaf = !hasChildren(a);
        const selected = selectedLeaf?.id === a.id;
        return (
          <Pressable
            key={a.id}
            style={[
              styles.optionRow,
              { borderColor: theme.buttonBorder },
              selected && { backgroundColor: theme.backgroundSelected, borderColor: theme.primary },
            ]}
            accessibilityRole="radio"
            accessibilityLabel={a.name}
            accessibilityState={{ checked: selected }}
            aria-checked={selected}
            onPress={() => handleSelect(a)}
          >
            <ThemedText style={{ fontSize: 20, fontWeight: '600', flex: 1 }}>{a.name}</ThemedText>
            <ThemedText style={{ fontSize: 24, marginLeft: 16 }}>
              {isLeaf ? (selected ? '●' : '○') : '›'}
            </ThemedText>
          </Pressable>
        );
      })}
      <Button
        style={styles.touchAction}
        textStyle={styles.actionText}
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
  tabBody: { gap: Spacing.four, padding: Spacing.four, borderRadius: 24 },
  statsRow: { gap: 12, flexWrap: 'wrap', flexDirection: 'row', justifyContent: 'space-between' },
  codeCol: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    alignItems: 'center',
    gap: Spacing.four,
  },
  codeDisplay: { flexDirection: 'row', gap: 8 },
  codeDot: {
    width: 52,
    height: 68,
    borderRadius: 18,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  keypad: { flexDirection: 'row', flexWrap: 'wrap', width: 180, justifyContent: 'center' },
  keyTile: {
    minHeight: 80,
    borderRadius: 22,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    margin: 4,
  },
  optionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 20,
    minHeight: 80,
    padding: Spacing.four,
  },
  resultBanner: { padding: Spacing.four, borderRadius: 24 },
  touchAction: { minHeight: 64, borderRadius: 20, paddingHorizontal: 24 },
  actionText: { fontSize: 18, fontWeight: '600' },
  ticketNumber: { fontSize: 64, lineHeight: 80, textAlign: 'center', paddingVertical: 16 },
});
