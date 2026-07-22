import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, ScrollView, StyleSheet, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import QRCode from 'qrcode';
import { CameraView } from 'expo-camera';
import jsQR from 'jsqr';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { useQueueTicketsRealtime } from '@/hooks/use-queue-tickets-realtime';
import { getQueueById } from '@/lib/api/queues';
import { getQueueAssignments } from '@/lib/api/queue-assignments';
import { cancelTicket, checkInByQueueId } from '@/lib/api/tickets';
import { buildQrPayload } from '@/lib/verification';
import type { Tables } from '@/types/database';

type QueueRow = Tables<'queues'> & { organization: { name: string } | null };
type Assignment = Tables<'queue_assignments'>;

const ACTIVE_STATUSES = ['waiting', 'called', 'in_progress'];

export default function UserQueueScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();

  const { tickets, loading: ticketsLoading } = useQueueTicketsRealtime(id ?? '');
  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [qrDataUri, setQrDataUri] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const scanningRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const animFrameRef = useRef<number>(0);
  const [scanResult, setScanResult] = useState<string | null>(null);

  const myTicket = useMemo(
    () => tickets.find((t) => t.user_id === user?.id && ACTIVE_STATUSES.includes(t.status)) ?? null,
    [tickets, user?.id],
  );

  useEffect(() => {
    if (!myTicket || !myTicket.confirmation_code) { setQrDataUri(null); return; }
    const payload = buildQrPayload(myTicket.id, myTicket.queue_id, myTicket.confirmation_code);
    QRCode.toDataURL(payload, { width: 200, margin: 1 }).then(setQrDataUri).catch(() => setQrDataUri(null));
  }, [myTicket]);

  async function handleCancel() {
    if (!myTicket) return;
    setCancelling(true);
    await cancelTicket(myTicket.id);
    setCancelling(false);
  }

  async function handleQrScanned(data: string) {
    if (scanningRef.current) return;
    scanningRef.current = true;
    let queueId: string | null = null;
    try { const parsed = JSON.parse(data); queueId = parsed.queueId || parsed.queue_id || null; } catch { queueId = null; }
    if (!queueId || queueId !== id || !user) {
      setScanResult(t('queue.verifyFail'));
      setTimeout(() => { setScanResult(null); scanningRef.current = false; }, 2000);
      return;
    }
    const res = await checkInByQueueId(queueId, user.id);
    setScanResult(res.ok ? t('queue.verifySuccess') : res.msg);
    setScanning(false);
    setTimeout(() => { setScanResult(null); scanningRef.current = false; }, 2000);
  }

  useEffect(() => {
    if (!scanning || Platform.OS !== 'web') return;
    let stream: MediaStream | null = null;
    let mounted = true;

    async function startCam() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!mounted) { stream.getTracks().forEach((t) => t.stop()); return; }
        const video = document.createElement('video');
        video.srcObject = stream;
        video.setAttribute('playsinline', '');
        video.style.width = '100%';
        video.style.height = '100%';
        video.style.objectFit = 'cover';
        video.play();
        videoRef.current = video;
        const container = document.getElementById('cam-preview'); if (container) { container.innerHTML = ''; container.appendChild(video); }
        const canvas = document.createElement('canvas');

        function scan() {
          if (!mounted) return;
          if (scanningRef.current || video.readyState < 2) { animFrameRef.current = requestAnimationFrame(scan); return; }
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (!ctx) { animFrameRef.current = requestAnimationFrame(scan); return; }
          ctx.drawImage(video, 0, 0);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const qr = jsQR(imageData.data, imageData.width, imageData.height);
          if (qr) { handleQrScanned(qr.data); return; }
          animFrameRef.current = requestAnimationFrame(scan);
        }
        animFrameRef.current = requestAnimationFrame(scan);
      } catch { setScanning(false); }
    }
    startCam();
    return () => { mounted = false; cancelAnimationFrame(animFrameRef.current); if (stream) stream.getTracks().forEach((t) => t.stop()); const c = document.getElementById('cam-preview'); if (c) c.innerHTML = ''; };
  }, [scanning, id, user]);

  useFocusEffect(
    useCallback(() => {
      if (!id || !user) return;
      setPageLoading(true);
      Promise.all([getQueueById(id), getQueueAssignments(id)]).then(([q, asgns]) => {
        setQueue(q as QueueRow | null);
        setAssignments(asgns);
        setPageLoading(false);
      });
    }, [id, user]),
  );

  if (pageLoading && ticketsLoading) {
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
  const rootAssignments = assignments.filter((a) => !a.parent_id).sort((a, b) => a.sort_order - b.sort_order);
  const childrenOf = (parentId: string) => assignments.filter((a) => a.parent_id === parentId).sort((a, b) => a.sort_order - b.sort_order);
  const address = [queue.address, queue.city, queue.country].filter(Boolean).join(', ');

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ title: queue.name }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        {!scanning ? (
          <>
            <ThemedView style={[styles.compactHeader, { borderColor: theme.border }]}>
              <ThemedText type="title">{queue.name}</ThemedText>
              {queue.organization?.name && <ThemedText type="smallBold">{queue.organization.name}</ThemedText>}
              {address.length > 0 && <ThemedText type="small">{address}</ThemedText>}
            </ThemedView>

            {myTicket ? (
              <ThemedView style={[styles.ticketCard, { borderColor: theme.border }]}>
                <ThemedView style={styles.ticketTop}>
                  <ThemedView>
                    <ThemedText type="smallBold">{myTicket.ticket_number ?? t('queue.yourTicket')}</ThemedText>
                    <ThemedText type="title">#{myTicket.position}</ThemedText>
                  </ThemedView>
                  <ThemedView style={[
                    styles.badge,
                    myTicket.status === 'waiting' && { backgroundColor: '#f59e0b' },
                    myTicket.status === 'called' && { backgroundColor: '#3b82f6' },
                    myTicket.status === 'in_progress' && { backgroundColor: '#8b5cf6' },
                  ]}>
                    <ThemedText style={styles.badgeText}>{t(`queue.ticketStatus.${myTicket.status}`)}</ThemedText>
                  </ThemedView>
                </ThemedView>

                {myTicket.slot_start && (
                  <ThemedText type="small">
                    {new Date(myTicket.slot_start).toLocaleDateString()}{' '}
                    {new Date(myTicket.slot_start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </ThemedText>
                )}

                {myTicket.confirmation_code && (
                  <ThemedText type="smallBold">
                    {t('queue.confirmationCode')}: {myTicket.confirmation_code}
                  </ThemedText>
                )}

                {qrDataUri && <Image source={{ uri: qrDataUri }} style={styles.ticketQr} />}

                <ThemedView style={styles.ticketActions}>
                  {(myTicket.status === 'waiting' || myTicket.status === 'called') && (
                    <Button title={cancelling ? t('common.loading') : t('queue.cancelBooking')} variant="danger" disabled={cancelling} onPress={handleCancel} />
                  )}
                  <Button title={t('queue.scanToCheckIn')} variant="secondary" onPress={() => setScanning(true)} />
                </ThemedView>
              </ThemedView>
            ) : (
              <ThemedView style={styles.bookCta}>
                <Button title={isDisabled ? t('queue.closed') : t('queue.bookNow')} fullWidth disabled={isDisabled} onPress={() => router.push(`/(app)/user/queues/${queue.id}/book` as any)} />
              </ThemedView>
            )}
          </>
        ) : (
          <ThemedView style={styles.scannerBody}>
            {Platform.OS === 'web' ? (
              <ThemedView style={styles.cameraPreview} nativeID="cam-preview" />
            ) : (
              <CameraView
                style={styles.cameraPreview}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={(res) => { if (res?.data) handleQrScanned(res.data); }}
              />
            )}
            <ThemedText type="small" style={{ textAlign: 'center' }}>{t('queue.pointAtMonitorQr')}</ThemedText>
            {scanResult && (
              <ThemedView style={[styles.resultBanner, { backgroundColor: scanResult.includes(t('queue.verifySuccess')) ? '#d4edda' : '#f8d7da' }]}>
                <ThemedText style={{ textAlign: 'center', fontWeight: '600', color: scanResult.includes(t('queue.verifySuccess')) ? 'green' : 'red' }}>{scanResult}</ThemedText>
              </ThemedView>
            )}
            <Button title={t('common.cancel')} variant="secondary" onPress={() => setScanning(false)} />
          </ThemedView>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  scroll: { padding: Spacing.four, gap: Spacing.three },
  compactHeader: { padding: Spacing.three, gap: Spacing.half, borderWidth: 1, borderRadius: Spacing.three },
  ticketCard: { padding: Spacing.three, gap: Spacing.two, borderWidth: 1, borderRadius: Spacing.three },
  ticketTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  badge: { paddingHorizontal: Spacing.two, paddingVertical: 2, borderRadius: 12 },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  ticketQr: { width: 140, height: 140, alignSelf: 'center' },
  ticketActions: { gap: Spacing.two },
  bookCta: { paddingVertical: Spacing.two },
  scannerBody: { gap: Spacing.three },
  cameraPreview: { width: '100%', height: 300, borderRadius: 12, overflow: 'hidden' },
  resultBanner: { padding: Spacing.three, borderRadius: 8 },
});
