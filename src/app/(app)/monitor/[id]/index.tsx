import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, ScrollView, StyleSheet, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import QRCode from 'qrcode';
import { CameraView } from 'expo-camera';
import jsQR from 'jsqr';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { AppColors } from '@/constants/colors';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { useQueueTicketsRealtime } from '@/hooks/use-queue-tickets-realtime';
import { getQueueById } from '@/lib/api/queues';
import { getQueueAssignments } from '@/lib/api/queue-assignments';
import { bookTicket, verifyTicket } from '@/lib/api/tickets';
import { parseQrPayload } from '@/lib/verification';
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';

type QueueRow = Tables<'queues'> & { organization: { name: string } | null };
type Assignment = Tables<'queue_assignments'>;

export default function MonitorConsoleScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, signOut } = useAuth();

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'verify' | 'walkin'>('verify');

  const { tickets } = useQueueTicketsRealtime(id ?? '');

  const waitingCount = useMemo(() => tickets.filter((t) => t.status === 'waiting').length, [tickets]);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      setLoading(true);
      Promise.all([getQueueById(id), getQueueAssignments(id)]).then(([q, asgns]) => {
        setQueue(q as QueueRow | null);
        setAssignments(asgns);
        setLoading(false);
      });
    }, [id])
  );

  if (loading) {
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

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ title: `${queue.name} — ${t('monitor.title')}`, headerBackTitle: t('common.back') }} />
      <ThemedView style={styles.header}>
        <ThemedText type="title">{queue.name}</ThemedText>
        {queue.organization?.name && <ThemedText type="small">{queue.organization.name}</ThemedText>}
        <ThemedText type="small">{t('queue.waiting', { count: waitingCount })}</ThemedText>
      </ThemedView>

      <ThemedView style={styles.tabRow}>
        {(['verify', 'walkin'] as const).map((tabKey) => (
          <Pressable
            key={tabKey}
            style={[styles.tab, tab === tabKey && { backgroundColor: theme.backgroundSelected }]}
            onPress={() => setTab(tabKey)}
          >
            <ThemedText>{t(`monitor.${tabKey === 'verify' ? 'verifyQr' : 'registerWalkin'}`)}</ThemedText>
          </Pressable>
        ))}
      </ThemedView>

      <ScrollView contentContainerStyle={styles.scroll}>
        {tab === 'verify' && <VerifyTab queueId={id!} />}
        {tab === 'walkin' && <WalkinTab queueId={id!} assignments={assignments} userId={user?.id} />}
      </ScrollView>

      <Button title={t('auth.signOut')} variant="secondary" fullWidth style={{ margin: Spacing.four }} onPress={() => signOut('/(auth)/sign-in')} />
    </SafeAreaView>
  );
}

function VerifyTab({ queueId }: { queueId: string }) {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [qrUri, setQrUri] = useState<string | null>(null);
  const [mode, setMode] = useState<'show' | 'scan'>('show');
  const scanningRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const animFrameRef = useRef<number>(0);

  function pressKey(k: string) {
    if (code.length >= 4) return;
    setCode((prev) => prev + k);
  }

  function pressBack() {
    setCode((prev) => prev.slice(0, -1));
  }

  const qrData = Platform.OS === 'web'
    ? `${window.location.origin}/user/queues/${queueId}`
    : `arrivio://user/queues/${queueId}`;

  useEffect(() => {
    QRCode.toDataURL(qrData, { width: 256, margin: 2 }).then(setQrUri);
  }, [qrData]);

  async function handleVerify() {
    if (code.length < 4 || verifying) return;
    setVerifying(true);
    setResult(null);

    const { data: tickets } = await supabase
      .from('tickets')
      .select('id,confirmation_code')
      .eq('queue_id', queueId)
      .in('status', ['waiting', 'called', 'in_progress'])
      .limit(10);

    if (!tickets?.length) {
      setResult({ ok: false, msg: t('queue.noTickets') });
      setVerifying(false);
      return;
    }

    const match = tickets.find((t) => t.confirmation_code === code);
    if (!match) {
      setResult({ ok: false, msg: t('queue.verifyFail') });
      setVerifying(false);
      return;
    }

    const res = await verifyTicket(match.id, code);
    setResult({ ok: res.valid, msg: res.valid ? t('queue.verifySuccess') : t('queue.verifyFail') });
    setVerifying(false);
    if (res.valid) setCode('');
  }

  async function handleScanResult(data: string) {
    if (scanningRef.current) return;
    scanningRef.current = true;
    const parsed = parseQrPayload(data);
    if (parsed && parsed.queueId === queueId) {
      setVerifying(true);
      const res = await verifyTicket(parsed.ticketId, parsed.confirmationCode);
      setResult({ ok: res.valid, msg: res.valid ? t('queue.verifySuccess') : t('queue.verifyFail') });
      setVerifying(false);
    }
    setTimeout(() => { scanningRef.current = false; }, 2000);
  }

  useEffect(() => {
    if (mode !== 'scan' || Platform.OS !== 'web') return;
    let stream: MediaStream | null = null;
    let mounted = true;

    async function startCam() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!mounted) { stream.getTracks().forEach((t) => t.stop()); return; }
        const video = document.createElement('video');
        video.srcObject = stream;
        video.setAttribute('playsinline', '');
        video.play();
        videoRef.current = video;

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
          if (qr) handleScanResult(qr.data);
          animFrameRef.current = requestAnimationFrame(scan);
        }
        animFrameRef.current = requestAnimationFrame(scan);
      } catch { }
    }
    startCam();
    return () => { mounted = false; cancelAnimationFrame(animFrameRef.current); if (stream) stream.getTracks().forEach((t) => t.stop()); };
  }, [mode, queueId]);

  return (
    <ThemedView style={styles.tabBody}>
      <ThemedView style={styles.modeRow}>
        <Pressable style={[styles.modeTab, mode === 'show' && styles.modeTabActive]} onPress={() => setMode('show')}>
          <ThemedText>{t('monitor.showQr')}</ThemedText>
        </Pressable>
        <Pressable style={[styles.modeTab, mode === 'scan' && styles.modeTabActive]} onPress={() => setMode('scan')}>
          <ThemedText>{t('monitor.scanQr')}</ThemedText>
        </Pressable>
      </ThemedView>

      {mode === 'show' ? (
        <ThemedView style={styles.verifyRow}>
          <ThemedView style={styles.qrCol}>
            {qrUri && <Image source={{ uri: qrUri }} style={styles.qrImage} />}
          </ThemedView>
          <ThemedView style={styles.codeCol}>
            <ThemedView style={styles.codeDisplay}>
              {[0, 1, 2, 3].map((i) => (
                <ThemedView key={i} style={[styles.codeDot, { borderColor: AppColors.inputBorder }, code[i] && { backgroundColor: AppColors.inputBorder }]}>
                  <ThemedText style={{ fontSize: 28, fontWeight: '700' }}>{code[i] || ''}</ThemedText>
                </ThemedView>
              ))}
            </ThemedView>
            <ThemedView style={styles.keypad}>
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k) => (
                <Pressable
                  key={k}
                  style={[styles.keyTile, { borderColor: AppColors.inputBorder }, k === '' && { borderColor: 'transparent' }]}
                  onPress={() => { if (k === '⌫') pressBack(); else if (k) pressKey(k); }}
                  disabled={k === ''}
                >
                  <ThemedText style={{ fontSize: 24, fontWeight: '600' }}>{k}</ThemedText>
                </Pressable>
              ))}
            </ThemedView>
            <Button title={verifying ? t('common.loading') : t('queue.verify')} onPress={handleVerify} loading={verifying} disabled={code.length < 4} />
          </ThemedView>
        </ThemedView>
      ) : (
        <ThemedView style={styles.scanBody}>
          {Platform.OS === 'web' ? (
            <ThemedView style={styles.camera} />
          ) : (
            <CameraView
              style={styles.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={(scanResult) => {
                if (scanResult?.data) handleScanResult(scanResult.data);
              }}
            />
          )}
          <ThemedText type="small">{t('monitor.pointAtQr')}</ThemedText>
        </ThemedView>
      )}

      {result && (
        <ThemedView style={[styles.resultBanner, { backgroundColor: result.ok ? '#d4edda' : '#f8d7da' }]}>
          <ThemedText style={{ color: result.ok ? 'green' : 'red', textAlign: 'center', fontWeight: '600' }}>{result.msg}</ThemedText>
        </ThemedView>
      )}
    </ThemedView>
  );
}

function WalkinTab({ queueId, assignments, userId }: { queueId: string; assignments: Assignment[]; userId?: string }) {
  const { t } = useTranslation();
  const [path, setPath] = useState<Assignment[]>([]);
  const [selectedLeaf, setSelectedLeaf] = useState<Assignment | null>(null);
  const [joining, setJoining] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const currentParent = path.length > 0 ? path[path.length - 1] : null;
  const levelItems = assignments
    .filter((a) => (currentParent ? a.parent_id === currentParent.id : !a.parent_id))
    .sort((a, b) => a.sort_order - b.sort_order);
  const hasChildren = (a: Assignment) => assignments.some((c) => c.parent_id === a.id);

  async function handleJoin() {
    if (!userId) return;
    setJoining(true);
    const ticket = await bookTicket({
      queueId,
      userId,
      assignmentId: selectedLeaf?.id ?? null,
    });
    setJoining(false);
    if (ticket) {
      setDone(ticket.ticket_number ?? `#${ticket.position}`);
      setPath([]);
      setSelectedLeaf(null);
    }
  }

  if (done) {
    return (
      <ThemedView style={styles.tabBody}>
        <ThemedText type="title" style={{ textAlign: 'center' }}>{t('monitor.joined')}</ThemedText>
        <ThemedText type="title" style={{ textAlign: 'center' }}>{done}</ThemedText>
        <Button title={t('common.accept')} onPress={() => setDone(null)} />
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.tabBody}>
      <ThemedText type="subtitle">{t('queue.services')}</ThemedText>
      {levelItems.map((a) => {
        const isLeaf = !hasChildren(a);
        const selected = selectedLeaf?.id === a.id;
        return (
          <Pressable
            key={a.id}
            style={[styles.optionRow, { borderColor: AppColors.inputBorder }, selected && { backgroundColor: '#e5e7eb' }]}
            onPress={() => {
              if (isLeaf) { setSelectedLeaf(a); }
              else { setPath((p) => [...p, a]); setSelectedLeaf(null); }
            }}
          >
            <ThemedText>{a.name}</ThemedText>
            <ThemedText type="small">{isLeaf ? (selected ? '●' : '○') : '›'}</ThemedText>
          </Pressable>
        );
      })}
      {assignments.length === 0 && (
        <ThemedText type="small">{t('book.noServicesGeneral')}</ThemedText>
      )}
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
  scroll: { padding: Spacing.four, gap: Spacing.three },
  tabBody: { gap: Spacing.two },
  modeRow: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.two },
  modeTab: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.one, borderRadius: 8 },
  modeTabActive: { backgroundColor: '#e5e7eb' },
  verifyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.four },
  scanBody: { gap: Spacing.two, alignItems: 'center' },
  camera: { width: '100%', height: 250, borderRadius: 12, overflow: 'hidden' },
  qrCol: { alignItems: 'center' },
  codeCol: { alignItems: 'center', gap: Spacing.two },
  qrImage: { width: 200, height: 200 },
  codeDisplay: { flexDirection: 'row', gap: 8 },
  codeDot: { width: 48, height: 56, borderRadius: 8, borderWidth: 2, justifyContent: 'center', alignItems: 'center' },
  keypad: { flexDirection: 'row', flexWrap: 'wrap', width: 180, justifyContent: 'center' },
  keyTile: { width: 56, height: 56, borderRadius: 8, borderWidth: 1, justifyContent: 'center', alignItems: 'center', margin: 2 },
  optionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderRadius: 8, padding: Spacing.three },
  resultBanner: { padding: Spacing.three, borderRadius: 8 },
});
