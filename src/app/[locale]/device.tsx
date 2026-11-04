import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { NoIndexHead } from '@/components/no-index-head';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { LaunchActions, LaunchCard } from '@/components/launch-layout';
import { SegmentedControl } from '@/components/segmented-control';
import { AttendanceMonitorConsole } from '@/components/attendance-monitor-console';
import { VerifyTab, WalkinTab, type TerminalTransport } from '@/components/ticket-monitor-tabs';
import { QueueMonitorView } from '@/components/queue-monitor-view';
import { PrinterAssistant } from '@/components/printer-assistant';
import {
  startDevicePairing,
  exchangeDevicePairing,
  getDeviceSnapshot,
  deviceCheckIn,
  deviceWalkIn,
  type DeviceScope,
  type DeviceSnapshot,
} from '@/lib/api/queue-devices';
import { deviceSessionStore, devicePrintPreference } from '@/lib/device-session-store';
import { ApiError } from '@/lib/api-client';
import { playCallSound } from '@/lib/sound';
import { Spacing, contentColumn } from '@/constants/theme';

/** Pairing only supplies a transport. Keypads, service tree, badges and display are shared with /monitor. */
export default function DeviceScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{
    scope?: string;
    queue?: string;
    persistent?: string;
    printer?: string;
  }>();
  const requestedScope =
    params.scope === 'terminal' || params.scope === 'display' ? params.scope : null;
  const [token, setToken] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [pairing, setPairing] = useState<Awaited<ReturnType<typeof startDevicePairing>> | null>(
    null,
  );
  const [snapshot, setSnapshot] = useState<DeviceSnapshot | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPrinter, setShowPrinter] = useState(params.printer === '1');
  const [automaticPrint, setAutomaticPrint] = useState(false);
  const [tab, setTab] = useState('verify');
  const [walkinKey, setWalkinKey] = useState(0);
  const operationKey = useRef<string | null>(null);
  const operationService = useRef<string | undefined>(undefined);
  const started = useRef(false);
  const printingQueue = useRef('');
  const [flash, setFlash] = useState(false);
  const seenCalls = useRef<Map<string, string> | null>(null);
  const persistentKey =
    params.persistent === '1' && params.queue && requestedScope
      ? `${params.queue}.${requestedScope}`
      : undefined;
  useEffect(() => {
    let active = true;
    void deviceSessionStore.get(persistentKey).then((value) => {
      if (active) {
        setToken(value);
        setAutomaticPrint(devicePrintPreference.get(persistentKey));
        setHydrated(true);
      }
    });
    return () => {
      active = false;
    };
  }, [persistentKey]);
  useEffect(() => {
    if (!hydrated || token || !requestedScope || started.current) return;
    started.current = true;
    void start(requestedScope);
  }, [hydrated, token, requestedScope]);
  useEffect(() => {
    if (!token) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const data = await getDeviceSnapshot(token!);
        if (!active) return;
        if (
          (requestedScope && data.scope !== requestedScope) ||
          (params.queue && data.queueId !== params.queue)
        ) {
          setError('launch.device.wrongConnection');
          return;
        }
        if (printingQueue.current !== data.queueId) {
          printingQueue.current = data.queueId;
          setAutomaticPrint(devicePrintPreference.get(`${data.queueId}.terminal`));
        }
        setSnapshot(data);
        setError('');
      } catch (cause) {
        if (!active) return;
        setError('launch.device.offline');
        if (cause instanceof ApiError && cause.status === 401) {
          await deviceSessionStore.set(null, persistentKey);
          setToken(null);
          setSnapshot(null);
          setError('launch.device.expired');
        }
      } finally {
        if (active) timer = setTimeout(poll, 5000);
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token, requestedScope, params.queue, persistentKey]);
  useEffect(() => {
    if (!pairing) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (Date.now() > Date.parse(pairing!.expiresAt)) {
        if (active) {
          setPairing(null);
          setError('launch.device.expired');
        }
        return;
      }
      try {
        const result = await exchangeDevicePairing(pairing!.pairingToken);
        if (!active) return;
        if (result.sessionToken) {
          await deviceSessionStore.set(result.sessionToken, persistentKey);
          setToken(result.sessionToken);
          setPairing(null);
          setError('');
          return;
        }
      } catch {
        if (active) setError('launch.device.offline');
      }
      if (active) timer = setTimeout(poll, 2500);
    }
    timer = setTimeout(poll, 1000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [pairing, persistentKey]);
  useEffect(() => {
    if (snapshot?.scope !== 'display') return;
    const calls = new Map(
      (snapshot.tickets ?? [])
        .filter((ticket) => ticket.status === 'called')
        .map((ticket) => [ticket.id, ticket.updated_at]),
    );
    const changed =
      seenCalls.current && [...calls].some(([id, time]) => seenCalls.current!.get(id) !== time);
    seenCalls.current = calls;
    if (!changed) return;
    playCallSound(snapshot.monitorSound ?? 'notification-announcement');
    setFlash(true);
    const timer = setTimeout(() => setFlash(false), 2000);
    return () => clearTimeout(timer);
  }, [snapshot]);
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
    await deviceSessionStore.set(null, persistentKey);
    setToken(null);
    setSnapshot(null);
    setPairing(null);
    changeAutomaticPrint(false);
    setError('');
    operationKey.current = null;
  }
  const changeAutomaticPrint = useCallback(
    (enabled: boolean) => {
      setAutomaticPrint(enabled);
      devicePrintPreference.set(enabled, snapshot ? `${snapshot.queueId}.terminal` : persistentKey);
    },
    [persistentKey, snapshot?.queueId],
  );
  const transport = useMemo<TerminalTransport>(
    () => ({
      canAutoPrint: async () =>
        automaticPrint && (await getDeviceSnapshot(token!)).autoPrint === true,
      verify: async (value) => {
        const result = await deviceCheckIn(token!, { code: value });
        return { valid: result.admitted, ticket: result.ticket };
      },
      walkin: async (serviceId) => {
        if (operationService.current !== serviceId) {
          operationKey.current = null;
          operationService.current = serviceId;
        }
        const result = await deviceWalkIn(
          token!,
          serviceId,
          (operationKey.current ??= `walkin_${Date.now()}_${Math.random().toString(36).slice(2)}`),
        );
        operationKey.current = null;
        return { ...result.ticket, duplicate: result.duplicate };
      },
      errorMessage: (cause) =>
        t(
          `launch.device.walkinError.${cause instanceof ApiError && ['unstaffed', 'slot_full', 'slot_reserved', 'service_required'].includes(cause.code ?? '') ? cause.code : 'failed'}`,
        ),
    }),
    [token, automaticPrint, t],
  );
  const nextOccurrence = snapshot?.occurrences?.find(
    (date) => Date.parse(date.ends_at) > Date.now(),
  );
  const occurrenceId = nextOccurrence?.id;
  const startsAt = nextOccurrence?.starts_at;
  const queueName = snapshot?.queueName ?? '';
  const attendanceTransport = useMemo(
    () => ({
      occurrence: occurrenceId && startsAt ? { id: occurrenceId, startsAt, queueName } : null,
      checkIn: async (id: string, input: { recoveryCode?: string; qrSecret?: string }) =>
        deviceCheckIn(token!, {
          occurrenceId: id,
          code: input.recoveryCode,
          qrSecret: input.qrSecret,
        }),
      canAutoPrint: transport.canAutoPrint,
    }),
    [occurrenceId, startsAt, queueName, token, transport],
  );
  const tickets = snapshot?.tickets ?? [];
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Stack.Screen options={{ headerShown: false }} />
      <NoIndexHead />
      <View style={{ padding: Spacing.three, gap: Spacing.two }}>
        {error ? <ThemedText accessibilityRole="alert">{t(error)}</ThemedText> : null}
        {!hydrated || (token && !snapshot && !error) ? (
          <ThemedText>{t('common.loading')}</ThemedText>
        ) : null}
        {token && params.printer === '1' ? (
          <LaunchActions>
            <Button
              title={t('launch.device.disconnect')}
              variant="ghost"
              onPress={() => void disconnect()}
            />
            {snapshot?.scope === 'terminal' ? (
              <Button
                title={t('launch.print.title')}
                variant="ghost"
                accessibilityState={{ expanded: showPrinter }}
                onPress={() => setShowPrinter(!showPrinter)}
              />
            ) : null}
            {Platform.OS === 'web' ? (
              <Button
                title={t('launch.device.fullscreen')}
                variant="ghost"
                onPress={() => {
                  void document.documentElement
                    .requestFullscreen?.()
                    .catch(() => setError('launch.device.fullscreenFailed'));
                }}
              />
            ) : null}
          </LaunchActions>
        ) : null}
      </View>
      {!token && hydrated ? (
        <ScrollView
          contentContainerStyle={{ padding: Spacing.four, gap: Spacing.three, ...contentColumn() }}
        >
          <ThemedText type="title">
            {t(requestedScope ? `launch.device.scope.${requestedScope}` : 'launch.device.title')}
          </ThemedText>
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
            </LaunchCard>
          ) : requestedScope ? (
            <Button
              title={t('common.retry')}
              loading={busy}
              onPress={() => void start(requestedScope)}
            />
          ) : (
            <ThemedText>{t('launch.device.useOwnerLink')}</ThemedText>
          )}
        </ScrollView>
      ) : null}
      {snapshot && error !== 'launch.device.wrongConnection' ? (
        snapshot.status !== 'active' ? (
          <ThemedText>{t('launch.registration.paused')}</ThemedText>
        ) : snapshot.scope === 'display' ? (
          <QueueMonitorView
            queueName={snapshot.queueName}
            monitorTheme={snapshot.monitorTheme}
            flash={flash}
            waitingTickets={tickets
              .filter((ticket) => ticket.status === 'waiting')
              .sort((a, b) => (a.position ?? 999) - (b.position ?? 999))
              .slice(0, 10)}
            recentTickets={tickets
              .filter((ticket) => ['in_progress', 'completed'].includes(ticket.status))
              .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
              .slice(0, 8)}
            callLog={tickets
              .filter((ticket) => ['called', 'in_progress'].includes(ticket.status))
              .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
              .map((ticket) => ({ ticketId: ticket.id, ticketNumber: ticket.ticket_number }))}
          />
        ) : (
          <View style={{ flex: 1 }}>
            {showPrinter ? (
              <ScrollView contentContainerStyle={{ padding: Spacing.four, ...contentColumn() }}>
                <PrinterAssistant
                  queueId={snapshot.queueId}
                  queueName={snapshot.queueName}
                  badges={snapshot.mode === 'attendance'}
                  initialAutomaticPrint={automaticPrint}
                  onAutomaticPrintChange={changeAutomaticPrint}
                  deviceScope="terminal"
                />
              </ScrollView>
            ) : snapshot.mode === 'attendance' ? (
              <AttendanceMonitorConsole
                queueId={snapshot.queueId}
                queueName={snapshot.queueName}
                scannerEnabled={snapshot.scannerEnabled}
                transport={attendanceTransport}
              />
            ) : (
              <>
                <View style={{ padding: Spacing.four, gap: Spacing.three, ...contentColumn() }}>
                  <ThemedText type="title">{snapshot.queueName}</ThemedText>
                  <SegmentedControl
                    touch
                    value={tab}
                    onChange={(value) => {
                      setTab(value);
                      if (value === 'walkin') setWalkinKey((key) => key + 1);
                    }}
                    options={[
                      { value: 'verify', label: t('monitor.verifyQr') },
                      { value: 'walkin', label: t('monitor.registerWalkin') },
                    ]}
                  />
                </View>
                <ScrollView contentContainerStyle={{ padding: Spacing.four, ...contentColumn() }}>
                  {tab === 'verify' ? (
                    <VerifyTab
                      queueId={snapshot.queueId}
                      queueName={snapshot.queueName}
                      assignments={snapshot.services ?? []}
                      scannerEnabled={snapshot.scannerEnabled === true}
                      transport={transport}
                    />
                  ) : (
                    <WalkinTab
                      key={walkinKey}
                      queueId={snapshot.queueId}
                      queueName={snapshot.queueName}
                      assignments={snapshot.services ?? []}
                      waitingCount={snapshot.waitingCount ?? 0}
                      onHome={() => setTab('verify')}
                      transport={transport}
                    />
                  )}
                </ScrollView>
              </>
            )}
          </View>
        )
      ) : null}
    </SafeAreaView>
  );
}
