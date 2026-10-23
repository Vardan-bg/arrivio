import { parseAppQr } from '@/lib/brand';
import { lhref } from '@/lib/i18n/href';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, ScrollView, Share, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { copyText } from '@/lib/clipboard';

import { Button } from '@/components/button';
import { QueuePrintingSettings } from '@/components/queue-printing-settings';
import { useReceiptPrinter } from '@/hooks/use-receipt-printer';
import { QRScanner } from '@/components/qr-scanner';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAttendanceRealtime } from '@/hooks/use-attendance-realtime';
import { formatDateTime } from '@/lib/datetime';
import {
  checkInAttendance,
  exportAttendanceRoster,
  getAttendanceAnalytics,
  getAttendanceRoster,
  getNextAttendanceOccurrence,
  markAttendanceNoShow,
  manualRegisterAttendance,
  undoAttendanceCheckIn,
  type AttendanceOccurrence,
  type AttendanceRoster,
  type AttendanceRosterEntry,
} from '@/lib/api/attendance';

export function AttendanceStaffConsole({
  queueId,
  monitor = false,
}: {
  queueId: string;
  monitor?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const [occurrence, setOccurrence] = useState<AttendanceOccurrence | null>(null);
  const [roster, setRoster] = useState<AttendanceRoster | null>(null);
  const [analytics, setAnalytics] = useState<Awaited<
    ReturnType<typeof getAttendanceAnalytics>
  > | null>(null);
  const [query, setQuery] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [showScanner, setShowScanner] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [showPrinting, setShowPrinting] = useState(false);
  const checkingIn = useRef(false);
  const { print, printing, printError, lastDocument } = useReceiptPrinter(queueId);

  async function printBadge(
    entry?: Pick<AttendanceRosterEntry, 'guestName' | 'firstName' | 'lastName'>,
    automatic = false,
  ) {
    if (!occurrence) return;
    const name = entry?.guestName || [entry?.firstName, entry?.lastName].filter(Boolean).join(' ');
    await print(
      {
        queueName: occurrence.queueName,
        number: '',
        kind: 'badge',
        attendeeName: name,
        issuedAt: new Date().toISOString(),
        locale: i18n.language || 'en',
        heading: t('queue.printing.badgeHeading'),
      },
      automatic,
    );
  }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await getNextAttendanceOccurrence(queueId);
      setOccurrence(next);
      if (next) {
        setRoster(await getAttendanceRoster(next.id));
        try {
          setAnalytics(await getAttendanceAnalytics(next.id));
        } catch {
          setAnalytics(null);
        }
      } else {
        setRoster(null);
        setAnalytics(null);
      }
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : t('common.error') });
    } finally {
      setLoading(false);
    }
  }, [queueId, t]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useAttendanceRealtime(queueId, load);

  const filtered = useMemo(() => {
    if (!roster) return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return roster.registrations;
    return roster.registrations.filter((entry) =>
      [entry.firstName, entry.lastName, entry.guestName, entry.guestEmail, entry.guestPhone]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(needle)),
    );
  }, [query, roster]);

  async function runCheckIn(input: {
    qrSecret?: string;
    recoveryCode?: string;
    registrationId?: string;
  }) {
    if (!occurrence || checkingIn.current) return;
    checkingIn.current = true;
    setResult(null);
    try {
      const response = await checkInAttendance(occurrence.id, input);
      setResult({
        ok: true,
        message: response.duplicate
          ? t('attendance.duplicateCheckIn')
          : t('attendance.checkInSuccess'),
      });
      setRecoveryCode('');
      if (!response.duplicate) {
        const entry = roster?.registrations.find(
          (candidate) => candidate.id === response.registration.id,
        );
        await printBadge(
          entry ?? { guestName: response.registration.guestName, firstName: null, lastName: null },
          true,
        );
      }
      await load();
    } catch (e) {
      setResult({
        ok: false,
        message: e instanceof Error ? e.message : t('attendance.checkInFailed'),
      });
    } finally {
      checkingIn.current = false;
    }
  }

  async function handleScan(data: string) {
    setShowScanner(false);
    const match = parseAppQr(data, 'attendance');
    if (!match || match.id !== occurrence?.id) {
      setResult({ ok: false, message: t('attendance.invalidQr') });
      return;
    }
    await runCheckIn({ qrSecret: match.credential });
  }

  async function handleRowAction(
    entry: AttendanceRosterEntry,
    action: 'checkIn' | 'undo' | 'noShow',
  ) {
    setWorkingId(entry.id);
    try {
      if (action === 'checkIn') await runCheckIn({ registrationId: entry.id });
      if (action === 'undo') {
        await undoAttendanceCheckIn(entry.id, 'Staff correction');
        await load();
      }
      if (action === 'noShow') {
        await markAttendanceNoShow(entry.id);
        await load();
      }
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : t('common.error') });
    } finally {
      setWorkingId(null);
    }
  }

  async function handleExport() {
    if (!occurrence) return;
    try {
      const { filename, csv } = await exportAttendanceRoster(occurrence.id);
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        URL.revokeObjectURL(url);
      } else {
        await Share.share({ title: filename, message: csv });
      }
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : t('common.error') });
    }
  }

  async function handleManualRegistration() {
    if (!occurrence || !manualName.trim() || !manualEmail.trim()) return;
    try {
      const response = await manualRegisterAttendance(occurrence.id, {
        firstName: manualName.trim(),
        email: manualEmail.trim(),
        phone: manualPhone.trim() || undefined,
      });
      setResult({ ok: true, message: t(`attendance.rsvp.${response.registration.rsvpStatus}`) });
      setManualName('');
      setManualEmail('');
      setManualPhone('');
      await load();
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : t('common.error') });
    }
  }

  if (loading && !roster) {
    return (
      <ThemedView style={styles.center}>
        <ThemedText>{t('common.loading')}</ThemedText>
      </ThemedView>
    );
  }

  if (!occurrence || !roster) {
    return (
      <ThemedView style={styles.center}>
        <ThemedText>{t('attendance.noOccurrence')}</ThemedText>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.root}>
      {showScanner && <QRScanner onScan={handleScan} onClose={() => setShowScanner(false)} />}
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <ThemedView style={styles.header}>
          <ThemedText type="title">{t('attendance.staffTitle')}</ThemedText>
          <ThemedText type="small">
            {occurrence.queueName} · {formatDateTime(occurrence.startsAt)}
          </ThemedText>
          <ThemedText type="small">
            {t('attendance.rosterSummary', {
              registered: roster.counts.going + roster.counts.maybe,
              checkedIn: roster.counts.checkedIn,
            })}
          </ThemedText>
          {analytics && (
            <ThemedText type="small">
              {t('attendance.analyticsSummary', {
                total: analytics.registrations.total,
                noShow: analytics.attendance.noShow,
                rate: Math.round(analytics.attendance.checkInRate * 100),
              })}
            </ThemedText>
          )}
          <Button
            title={t('attendance.copyLink')}
            variant="secondary"
            onPress={() => {
              const link =
                Platform.OS === 'web' && typeof window !== 'undefined'
                  ? `${window.location.origin}${lhref('/events/')}${occurrence.id}`
                  : `attndio://attendance/${occurrence.id}`;
              void copyText(link);
            }}
          />
          <Button title={t('attendance.exportRoster')} variant="secondary" onPress={handleExport} />
          {!monitor && (
            <Button
              title={t('queue.printing.title')}
              variant="secondary"
              accessibilityState={{ expanded: showPrinting }}
              aria-expanded={showPrinting}
              onPress={() => setShowPrinting(!showPrinting)}
            />
          )}
          {!monitor && showPrinting && (
            <QueuePrintingSettings queueId={queueId} queueName={occurrence.queueName} badges />
          )}
          <Button
            title={t('queue.printing.blankBadge')}
            variant="secondary"
            disabled={printing}
            onPress={() => printBadge()}
          />
        </ThemedView>

        <ThemedView style={styles.actions}>
          <Button title={t('attendance.scanQr')} onPress={() => setShowScanner(true)} />
          <ThemedView style={styles.recoveryRow}>
            <ThemedInput
              value={recoveryCode}
              onChangeText={setRecoveryCode}
              placeholder={t('attendance.recoveryCode')}
              autoCapitalize="characters"
              style={styles.recoveryInput}
            />
            <Button
              title={t('attendance.checkIn')}
              variant="secondary"
              disabled={!recoveryCode.trim()}
              onPress={() => runCheckIn({ recoveryCode })}
            />
          </ThemedView>
          <ThemedText type="smallBold">{t('attendance.manualRegistration')}</ThemedText>
          <ThemedInput
            value={manualName}
            onChangeText={setManualName}
            placeholder={t('common.firstName')}
          />
          <ThemedInput
            value={manualEmail}
            onChangeText={setManualEmail}
            placeholder={t('auth.email')}
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <ThemedInput
            value={manualPhone}
            onChangeText={setManualPhone}
            placeholder={t('attendance.phoneOptional')}
            keyboardType="phone-pad"
          />
          <Button
            title={t('attendance.addAttendee')}
            variant="secondary"
            disabled={!manualName.trim() || !manualEmail.trim()}
            onPress={handleManualRegistration}
          />
        </ThemedView>

        {result && (
          <ThemedText style={[styles.result, { color: result.ok ? '#15803d' : '#b91c1c' }]}>
            {result.message}
          </ThemedText>
        )}
        {printError && (
          <ThemedView style={styles.actions}>
            <ThemedText accessibilityRole="alert" style={{ color: theme.danger }}>
              {printError}
            </ThemedText>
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

        <ThemedInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('attendance.searchRoster')}
        />
        {filtered.map((entry) => {
          const displayName =
            entry.guestName ||
            [entry.firstName, entry.lastName].filter(Boolean).join(' ') ||
            entry.guestEmail ||
            t('attendance.unnamedGuest');
          const canCheckIn = entry.rsvpStatus === 'going';
          return (
            <ThemedView key={entry.id} style={[styles.entry, { borderColor: theme.border }]}>
              <ThemedView style={styles.entryHeader}>
                <ThemedView style={{ flex: 1 }}>
                  <ThemedText type="subtitle">{displayName}</ThemedText>
                  {entry.guestEmail && <ThemedText type="small">{entry.guestEmail}</ThemedText>}
                </ThemedView>
                <ThemedText type="smallBold">{t(`attendance.rsvp.${entry.rsvpStatus}`)}</ThemedText>
              </ThemedView>
              <ThemedText type="small">
                {t(`attendance.status.${entry.attendanceStatus}`)}
              </ThemedText>
              <ThemedView style={styles.entryActions}>
                {canCheckIn && (
                  <Button
                    title={t('queue.printing.printBadge')}
                    accessibilityLabel={t('queue.printing.printBadgeFor', { name: displayName })}
                    variant="secondary"
                    disabled={printing}
                    onPress={() => printBadge(entry)}
                  />
                )}
                {canCheckIn && entry.attendanceStatus === 'not_checked_in' && (
                  <Pressable
                    disabled={workingId === entry.id}
                    onPress={() => handleRowAction(entry, 'checkIn')}
                  >
                    <ThemedText type="link">{t('attendance.checkIn')}</ThemedText>
                  </Pressable>
                )}
                {entry.attendanceStatus === 'checked_in' && (
                  <Pressable
                    disabled={workingId === entry.id}
                    onPress={() => handleRowAction(entry, 'undo')}
                  >
                    <ThemedText type="link">{t('attendance.undoCheckIn')}</ThemedText>
                  </Pressable>
                )}
                {canCheckIn && entry.attendanceStatus === 'not_checked_in' && (
                  <Pressable
                    disabled={workingId === entry.id}
                    onPress={() => handleRowAction(entry, 'noShow')}
                  >
                    <ThemedText style={styles.dangerText}>{t('attendance.markNoShow')}</ThemedText>
                  </Pressable>
                )}
              </ThemedView>
            </ThemedView>
          );
        })}
        {filtered.length === 0 && <ThemedText>{t('attendance.noRosterMatches')}</ThemedText>}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: { flex: 1 },
  content: {
    padding: Spacing.four,
    gap: Spacing.two,
    paddingBottom: Spacing.four,
    ...contentColumn(),
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  header: { gap: Spacing.half },
  actions: { gap: Spacing.two },
  recoveryRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  recoveryInput: { flex: 1 },
  result: { fontWeight: '600' },
  entry: { borderWidth: 1, borderRadius: 10, padding: Spacing.two, gap: Spacing.one },
  entryHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  entryActions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  dangerText: { color: '#b91c1c', fontWeight: '600' },
});
