import { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { NoIndexHead } from '@/components/no-index-head';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedInput } from '@/components/themed-input';
import { QRScanner } from '@/components/qr-scanner';
import { PrinterAssistant } from '@/components/printer-assistant';
import { LaunchActions, LaunchCard } from '@/components/launch-layout';
import {
  startDevicePairing,
  exchangeDevicePairing,
  getDeviceSnapshot,
  deviceCheckIn,
  deviceWalkIn,
  type DeviceScope,
  type DeviceSnapshot,
} from '@/lib/api/queue-devices';
import { deviceSessionStore } from '@/lib/device-session-store';
import { ApiError } from '@/lib/api-client';
import { parseAppQr } from '@/lib/brand';
import { printReceipt } from '@/lib/print-receipt';
import { getQueuePrinting, type PrintableTicket } from '@/lib/ticket-printing';
import { Spacing, contentColumn } from '@/constants/theme';

export default function DeviceScreen() {
  const { t, i18n } = useTranslation();
  const [token, setToken] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [pairing, setPairing] = useState<Awaited<ReturnType<typeof startDevicePairing>> | null>(
    null,
  );
  const [snapshot, setSnapshot] = useState<DeviceSnapshot | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [input, setInput] = useState('');
  const [occurrenceId, setOccurrenceId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [scanning, setScanning] = useState(false);
  const [showPrinter, setShowPrinter] = useState(false);
  const [automaticPrint, setAutomaticPrint] = useState(false);
  const [result, setResult] = useState<PrintableTicket | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printFailed, setPrintFailed] = useState(false);
  const operationKey = useRef<string | null>(null);
  const [duplicate, setDuplicate] = useState(false);
  const [pollRevision, setPollRevision] = useState(0);
  const revision = useRef(0);
  useEffect(() => {
    let active = true;
    void deviceSessionStore.get().then((value) => {
      if (active) {
        setToken(value);
        setHydrated(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!result || printing || printFailed) return;
    const timer = setTimeout(() => {
      setResult(null);
      operationKey.current = null;
    }, 15_000);
    return () => clearTimeout(timer);
  }, [result, printing, printFailed]);
  useEffect(() => {
    if (!token) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const data = await getDeviceSnapshot(token);
        if (active) {
          setSnapshot(data);
          setError('');
        }
      } catch (cause) {
        if (active) {
          setError('launch.device.offline');
          if (cause instanceof ApiError && cause.status === 401) {
            await deviceSessionStore.set(null);
            setToken(null);
            setSnapshot(null);
            setError('launch.device.expired');
          }
        }
      } finally {
        if (active) timer = setTimeout(poll, 5000);
      }
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token, pollRevision]);
  useEffect(() => {
    if (!pairing) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (Date.now() > Date.parse(pairing.expiresAt)) {
        if (active) {
          setPairing(null);
          setError('launch.device.expired');
        }
        return;
      }
      try {
        const response = await exchangeDevicePairing(pairing.pairingToken);
        if (!active) return;
        if (response.sessionToken) {
          await deviceSessionStore.set(response.sessionToken);
          setToken(response.sessionToken);
          setPairing(null);
          setError('');
          return;
        }
      } catch (cause) {
        if (active) {
          if (cause instanceof ApiError && cause.status === 410) {
            setPairing(null);
            setError('launch.device.expired');
            return;
          }
          setError('launch.device.offline');
        }
      }
      if (active) timer = setTimeout(poll, 2500);
    };
    timer = setTimeout(poll, 1000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [pairing]);
  async function start(scope: DeviceScope) {
    setBusy(true);
    setError('');
    try {
      setPairing(await startDevicePairing(scope));
    } catch {
      setError('launch.device.error');
    } finally {
      setBusy(false);
    }
  }
  async function disconnect() {
    operationKey.current = null;
    revision.current++;
    await deviceSessionStore.set(null);
    setToken(null);
    setSnapshot(null);
    setResult(null);
    setPairing(null);
    setShowPrinter(false);
    setAutomaticPrint(false);
    setInput('');
    setOccurrenceId('');
    setServiceId('');
    setScanning(false);
  }
  async function print(document: PrintableTicket) {
    setPrinting(true);
    setPrintFailed(false);
    try {
      const preferences = await getQueuePrinting(snapshot!.queueId);
      await printReceipt(
        {
          ...document,
          attendeeName: preferences.badgeName === 'blank' ? '' : document.attendeeName,
        },
        preferences,
      );
    } catch {
      setError('launch.print.failed');
      setPrintFailed(true);
    } finally {
      setPrinting(false);
    }
  }
  async function admit(qr?: { id: string; credential: string }, walkin = false) {
    if (!token || !snapshot || busyRef.current) return;
    if (qr && qr.id !== (snapshot.mode === 'attendance' ? occurrenceId : snapshot.queueId)) {
      setScanning(false);
      setError('launch.device.invalidQr');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError('');
    setResult(null);
    setScanning(false);
    const current = revision.current;
    try {
      const admission = walkin
        ? await deviceWalkIn(
            token,
            serviceId,
            (operationKey.current ??= `walkin_${Date.now()}_${Math.random().toString(36).slice(2)}`),
          )
        : await deviceCheckIn(
            token,
            snapshot.mode === 'attendance'
              ? { occurrenceId, ...(qr ? { qrSecret: qr.credential } : { code: input }) }
              : { code: qr?.credential ?? input },
          );
      if (current !== revision.current) return;
      const document: PrintableTicket = {
        queueName: snapshot.queueName,
        number: admission.number,
        issuedAt: new Date().toISOString(),
        locale: i18n.resolvedLanguage || 'en',
        heading: t('launch.device.admitted'),
        kind: snapshot.mode === 'attendance' ? 'badge' : 'ticket',
        attendeeName:
          'attendeeName' in admission && typeof admission.attendeeName === 'string'
            ? admission.attendeeName
            : undefined,
      };
      setDuplicate('duplicate' in admission && !!admission.duplicate);
      setResult(document);
      setInput('');
      if (automaticPrint && !('duplicate' in admission && admission.duplicate)) {
        try {
          const policy = await getDeviceSnapshot(token);
          if (current === revision.current && policy.autoPrint) await print(document);
        } catch {
          setError('launch.print.failed');
          setPrintFailed(true);
        }
      }
    } catch (cause) {
      if (current === revision.current)
        setError(
          cause instanceof ApiError && cause.status === 401
            ? 'launch.device.expired'
            : 'launch.device.admissionFailed',
        );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Stack.Screen options={{ headerShown: false }} />
      <NoIndexHead />
      <ScrollView
        contentContainerStyle={{ padding: Spacing.four, gap: Spacing.three, ...contentColumn() }}
        keyboardShouldPersistTaps="handled"
      >
        <ThemedText type="title">{snapshot?.queueName ?? t('launch.device.title')}</ThemedText>
        {error ? <ThemedText accessibilityRole="alert">{t(error)}</ThemedText> : null}
        {!hydrated || (token && !snapshot && !error) ? (
          <ThemedText>{t('common.loading')}</ThemedText>
        ) : null}
        {!token && hydrated ? (
          <>
            <ThemedText>{t('launch.device.startHint')}</ThemedText>
            {pairing ? (
              <LaunchCard title={t('launch.device.code')}>
                <ThemedText selectable type="title">
                  {pairing.code.slice(0, 5)} {pairing.code.slice(5)}
                </ThemedText>
                <ThemedText>{t('launch.device.waiting')}</ThemedText>
                <ThemedText type="small">
                  {t('launch.device.expires', {
                    date: new Date(pairing.expiresAt).toLocaleTimeString(),
                  })}
                </ThemedText>
                <Button
                  title={t('common.cancel')}
                  variant="secondary"
                  onPress={() => setPairing(null)}
                />
              </LaunchCard>
            ) : (
              <LaunchActions>
                {(['terminal', 'display'] as const).map((scope) => (
                  <Button
                    key={scope}
                    title={t(`launch.device.scope.${scope}`)}
                    loading={busy}
                    onPress={() => void start(scope)}
                  />
                ))}
              </LaunchActions>
            )}
            <ThemedText>{t('launch.device.terminal')}</ThemedText>
            <ThemedText>{t('launch.device.display')}</ThemedText>
          </>
        ) : null}
        {token ? (
          <LaunchActions>
            <Button
              title={t('launch.device.disconnect')}
              variant="secondary"
              disabled={busy || printing}
              onPress={() => void disconnect()}
            />
            <Button
              title={t('common.retry')}
              variant="secondary"
              onPress={() => setPollRevision(pollRevision + 1)}
            />
            {Platform.OS === 'web' ? (
              <Button
                title={t('launch.device.fullscreen')}
                variant="secondary"
                onPress={() => {
                  void document.documentElement
                    .requestFullscreen?.()
                    .catch(() => setError('launch.device.fullscreenFailed'));
                }}
              />
            ) : null}
          </LaunchActions>
        ) : null}
        {snapshot?.status !== 'active' && snapshot ? (
          <ThemedText>{t('launch.registration.paused')}</ThemedText>
        ) : null}
        {snapshot?.scope === 'display' ? (
          <>
            <ThemedText type="small">{t('launch.device.readOnly')}</ThemedText>
            {['called', 'in_progress', 'waiting'].map((status) => (
              <LaunchCard key={status} title={t(`queue.ticketStatus.${status}`)}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three }}>
                  {snapshot.tickets
                    ?.filter((ticket) => ticket.status === status)
                    .map((ticket, index) => (
                      <ThemedText
                        key={`${ticket.ticket_number}-${index}`}
                        style={{ fontSize: 32, lineHeight: 40, fontWeight: '700' }}
                      >
                        {ticket.ticket_number}
                      </ThemedText>
                    ))}
                </View>
              </LaunchCard>
            ))}
          </>
        ) : null}
        {snapshot?.scope === 'terminal' && token ? (
          <>
            <ThemedText>{t('launch.help.terminal')}</ThemedText>
            {snapshot.mode === 'attendance' ? (
              <LaunchActions>
                {snapshot.occurrences?.map((date) => (
                  <Button
                    key={date.id}
                    title={new Date(date.starts_at).toLocaleString()}
                    variant="secondary"
                    accessibilityRole="radio"
                    accessibilityState={{ checked: occurrenceId === date.id }}
                    onPress={() => setOccurrenceId(date.id)}
                  />
                ))}
              </LaunchActions>
            ) : null}
            <ThemedInput
              value={input}
              onChangeText={setInput}
              accessibilityLabel={t('launch.device.passCode')}
              placeholder={t('launch.device.passCode')}
              maxLength={128}
              autoCapitalize="characters"
            />
            <LaunchActions>
              <Button
                title={t('launch.device.checkIn')}
                loading={busy}
                disabled={
                  snapshot.status !== 'active' ||
                  !input.trim() ||
                  (snapshot.mode === 'attendance' && !occurrenceId)
                }
                onPress={() => void admit()}
              />
              {snapshot.scannerEnabled ? (
                <Button
                  title={t('monitor.scanQr')}
                  variant="secondary"
                  disabled={
                    busy ||
                    snapshot.status !== 'active' ||
                    (snapshot.mode === 'attendance' && !occurrenceId)
                  }
                  onPress={() => setScanning(true)}
                />
              ) : null}
            </LaunchActions>
            {scanning ? (
              <QRScanner
                onClose={() => setScanning(false)}
                onScan={(value) => {
                  const parsed = parseAppQr(
                    value,
                    snapshot.mode === 'attendance' ? 'attendance' : 'verify',
                  );
                  if (parsed) void admit(parsed);
                  else setError('launch.device.invalidQr');
                }}
              />
            ) : null}
            {snapshot.mode !== 'attendance' ? (
              <LaunchCard title={t('monitor.registerWalkin')}>
                <LaunchActions>
                  {snapshot.services?.map((service) => (
                    <Button
                      key={service.id}
                      title={service.name}
                      variant="secondary"
                      accessibilityRole="radio"
                      accessibilityState={{ checked: serviceId === service.id }}
                      onPress={() => setServiceId(service.id)}
                    />
                  ))}
                </LaunchActions>
                <Button
                  title={t('monitor.registerWalkin')}
                  loading={busy}
                  disabled={!serviceId || snapshot.status !== 'active' || !!result}
                  onPress={() => void admit(undefined, true)}
                />
              </LaunchCard>
            ) : null}
            {result ? (
              <LaunchCard
                title={t(duplicate ? 'launch.device.alreadyAdmitted' : 'launch.device.admitted')}
              >
                <ThemedText accessibilityLiveRegion="polite">{result.number}</ThemedText>
                <Button
                  title={t('launch.print.reprint')}
                  variant="secondary"
                  disabled={printing || busy}
                  onPress={() => void print(result)}
                />
                <Button
                  title={t('launch.device.nextGuest')}
                  variant="secondary"
                  disabled={printing || busy}
                  onPress={() => {
                    setResult(null);
                    setPrintFailed(false);
                    operationKey.current = null;
                  }}
                />
              </LaunchCard>
            ) : null}
            <Button
              title={t('launch.print.title')}
              variant="ghost"
              accessibilityState={{ expanded: showPrinter }}
              onPress={() => setShowPrinter(!showPrinter)}
            />
            {showPrinter ? (
              <PrinterAssistant
                queueId={snapshot.queueId}
                queueName={snapshot.queueName}
                badges={snapshot.mode === 'attendance'}
                onAutomaticPrintChange={setAutomaticPrint}
              />
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
