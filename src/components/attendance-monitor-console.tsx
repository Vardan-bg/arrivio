import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Printer, QrCode } from '@/components/icons';
import { Button } from '@/components/button';
import { QRScanner } from '@/components/qr-scanner';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useReceiptPrinter } from '@/hooks/use-receipt-printer';
import { ATTENDANCE_CODE_ALPHABET, ATTENDANCE_CODE_LENGTH } from '@/lib/attendance-code';
import {
  checkInAttendance,
  getNextAttendanceOccurrence,
  type AttendanceOccurrence,
} from '@/lib/api/attendance';
import { parseAppQr } from '@/lib/brand';
import { formatDateTime } from '@/lib/datetime';
import type { PrintableTicket } from '@/lib/ticket-printing';

const KEYS = `23456789${ATTENDANCE_CODE_ALPHABET.replace(/[2-9]/g, '')}`.split('');

/** The entrance terminal shows only one admission, never the staff roster. */
export function AttendanceMonitorConsole({
  queueId,
  queueName,
  scannerEnabled = false,
  transport,
}: {
  queueId: string;
  queueName: string;
  scannerEnabled?: boolean;
  transport?: {
    occurrence: Pick<AttendanceOccurrence, 'id' | 'queueName' | 'startsAt'> | null;
    checkIn: (
      id: string,
      input: { recoveryCode?: string; qrSecret?: string },
    ) => Promise<{ attendeeName?: string; duplicate?: boolean }>;
    canAutoPrint: () => Promise<boolean>;
  };
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const columns = width >= 600 ? 8 : width >= 360 ? 6 : 5;
  const keyWidth = Math.floor(
    (Math.min(width - Spacing.four * 2, 720) - (columns - 1) * 8) / columns,
  );
  const [occurrence, setOccurrence] = useState<Pick<
    AttendanceOccurrence,
    'id' | 'queueName' | 'startsAt'
  > | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  if (!scannerEnabled && scanning) setScanning(false);
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const [result, setResult] = useState<{
    name: string;
    duplicate: boolean;
    badge: PrintableTicket;
  } | null>(null);
  const [printOutcome, setPrintOutcome] = useState<string | null>(null);
  const { print, printing } = useReceiptPrinter(queueId, transport?.canAutoPrint);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      setOccurrence(transport ? transport.occurrence : await getNextAttendanceOccurrence(queueId));
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [queueId, transport]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const reset = useCallback(() => {
    setCode('');
    setError(null);
    setResult(null);
    setPrintOutcome(null);
    setScanning(false);
    void load();
  }, [load]);

  useEffect(() => {
    if (!result || working || printing) return;
    const timer = setTimeout(reset, 30_000);
    return () => clearTimeout(timer);
  }, [result, working, printing, printOutcome, reset]);

  function updateCode(value: string) {
    setCode(
      [...value.toUpperCase()]
        .filter((key) => ATTENDANCE_CODE_ALPHABET.includes(key))
        .join('')
        .slice(0, ATTENDANCE_CODE_LENGTH),
    );
    setError(null);
  }

  async function admit(input: { recoveryCode?: string; qrSecret?: string }) {
    if (!occurrence || busy.current) return;
    busy.current = true;
    setWorking(true);
    setError(null);
    setScanning(false);
    try {
      const response = transport
        ? await transport.checkIn(occurrence.id, input)
        : await checkInAttendance(occurrence.id, input);
      const name =
        response.attendeeName?.trim() ||
        ('registration' in response ? response.registration.guestName?.trim() : '') ||
        '';
      const badge: PrintableTicket = {
        kind: 'badge',
        number: '',
        attendeeName: name,
        queueName: occurrence.queueName,
        issuedAt: new Date().toISOString(),
        locale: i18n.language || 'en',
        heading: t('queue.printing.badgeHeading'),
      };
      setCode('');
      setResult({ name, duplicate: !!response.duplicate, badge });
      // A repeated scan never silently issues a second badge. Explicit reprints remain available.
      setPrintOutcome(response.duplicate ? 'disabled' : await print(badge, true));
    } catch {
      setError(t('attendance.terminal.codeFailed'));
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  function scan(data: string) {
    const pass = parseAppQr(data, 'attendance');
    if (!pass || pass.id !== occurrence?.id) {
      setScanning(false);
      setError(t('attendance.invalidQr'));
      return;
    }
    void admit({ qrSecret: pass.credential });
  }

  return (
    <ThemedView style={styles.root}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.content}>
          <ThemedText type="subtitle" style={styles.eventName}>
            {occurrence?.queueName || queueName}
          </ThemedText>
          {occurrence && (
            <ThemedText type="small" themeColor="textSecondary">
              {formatDateTime(occurrence.startsAt)}
            </ThemedText>
          )}
          {loading && !occurrence ? (
            <ThemedText>{t('common.loading')}</ThemedText>
          ) : loadFailed || !occurrence ? (
            <>
              <ThemedText accessibilityRole="alert">
                {t(loadFailed ? 'attendance.terminal.unavailable' : 'attendance.noOccurrence')}
              </ThemedText>
              <Button title={t('common.retry')} onPress={load} />
            </>
          ) : result ? (
            <View style={styles.result}>
              <CheckCircle2 size={64} color={theme.primary} />
              <ThemedText type="title" accessibilityRole="alert" style={styles.centerText}>
                {t(
                  result.duplicate ? 'attendance.duplicateCheckIn' : 'attendance.terminal.welcome',
                )}
              </ThemedText>
              {!!result.name && (
                <ThemedText type="subtitle" style={styles.centerText}>
                  {result.name}
                </ThemedText>
              )}
              {printing || working ? (
                <ThemedText>{t('attendance.terminal.printing')}</ThemedText>
              ) : printOutcome === 'failed' ? (
                <ThemedText accessibilityRole="alert" style={styles.centerText}>
                  {t('attendance.terminal.printFailed')}
                </ThemedText>
              ) : printOutcome === 'sent' ? (
                <ThemedText>{t('attendance.terminal.badgeSent')}</ThemedText>
              ) : null}
              <Button
                title={t(
                  printOutcome === 'failed'
                    ? 'queue.printing.retry'
                    : printOutcome === 'sent'
                      ? 'attendance.terminal.printAgain'
                      : 'queue.printing.printBadge',
                )}
                icon={Printer}
                variant="secondary"
                disabled={working || printing}
                fullWidth
                style={styles.action}
                onPress={async () => setPrintOutcome(await print(result.badge))}
              />
              <Button
                title={t('attendance.terminal.next')}
                disabled={working || printing}
                onPress={reset}
                fullWidth
                style={styles.action}
              />
            </View>
          ) : (
            <>
              <ThemedText type="title" style={styles.centerText}>
                {t('attendance.terminal.enterCode')}
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.centerText}>
                {t(
                  scannerEnabled
                    ? 'attendance.terminal.codeHint'
                    : 'attendance.terminal.codeOnlyHint',
                )}
              </ThemedText>
              <ThemedInput
                accessibilityLabel={t('attendance.recoveryCode')}
                placeholder={t('attendance.recoveryCode')}
                value={code}
                onChangeText={updateCode}
                maxLength={ATTENDANCE_CODE_LENGTH}
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect={false}
                showSoftInputOnFocus={false}
                editable={!working}
                onSubmitEditing={() =>
                  code.length === ATTENDANCE_CODE_LENGTH && void admit({ recoveryCode: code })
                }
                style={styles.code}
              />
              <View style={styles.keypad}>
                {KEYS.map((key) => (
                  <Button
                    key={key}
                    title={key}
                    variant="secondary"
                    disabled={working || code.length === ATTENDANCE_CODE_LENGTH}
                    onPress={() => updateCode(code + key)}
                    style={{
                      width: keyWidth,
                      minHeight: 64,
                      borderRadius: 18,
                      paddingHorizontal: 0,
                    }}
                    textStyle={styles.keyText}
                  />
                ))}
              </View>
              <View style={styles.editRow}>
                <Button
                  title={t('attendance.terminal.clear')}
                  variant="ghost"
                  disabled={working || !code}
                  onPress={() => updateCode('')}
                  style={styles.editButton}
                />
                <Button
                  title={t('attendance.terminal.delete')}
                  variant="secondary"
                  disabled={working || !code}
                  onPress={() => updateCode(code.slice(0, -1))}
                  style={styles.editButton}
                />
              </View>
              {error && (
                <ThemedText
                  accessibilityRole="alert"
                  style={[styles.centerText, { color: theme.danger }]}
                >
                  {error}
                </ThemedText>
              )}
              <Button
                title={t('attendance.checkIn')}
                loading={working}
                disabled={code.length !== ATTENDANCE_CODE_LENGTH}
                onPress={() => admit({ recoveryCode: code })}
                fullWidth
                style={styles.action}
                textStyle={styles.actionText}
              />
              {scannerEnabled && (
                <Button
                  title={t('attendance.scanQr')}
                  icon={QrCode}
                  variant="secondary"
                  disabled={working}
                  onPress={() => setScanning(true)}
                  fullWidth
                  style={styles.action}
                />
              )}
            </>
          )}
        </View>
      </ScrollView>
      {scannerEnabled && scanning && <QRScanner onScan={scan} onClose={() => setScanning(false)} />}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flexGrow: 1, alignItems: 'center', padding: Spacing.four },
  content: { width: '100%', maxWidth: 720, alignItems: 'center', gap: Spacing.two },
  eventName: { textAlign: 'center', marginTop: Spacing.two },
  centerText: { textAlign: 'center' },
  code: {
    width: '100%',
    fontSize: 32,
    letterSpacing: 6,
    textAlign: 'center',
    minHeight: 64,
    marginVertical: Spacing.two,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
  },
  keyText: { fontSize: 22 },
  editRow: { flexDirection: 'row', gap: Spacing.two, width: '100%' },
  editButton: { flex: 1, minHeight: 56 },
  action: { minHeight: 64, borderRadius: 20 },
  actionText: { fontSize: 20 },
  result: {
    width: '100%',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.four,
  },
});
