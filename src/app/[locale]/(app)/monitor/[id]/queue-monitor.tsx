import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { getQueueById } from '@/lib/api/queues';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { lhref } from '@/lib/i18n/href';
import { supabase } from '@/lib/supabase';
import { useQueueTicketsRealtime } from '@/hooks/use-queue-tickets-realtime';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { playCallSound } from '@/lib/sound';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';

type Theme = 'light' | 'dark';

function resolveTheme(setting: string, system: ReturnType<typeof useColorScheme>): Theme {
  if (setting === 'light') return 'light';
  if (setting === 'dark') return 'dark';
  return system === 'dark' ? 'dark' : 'light';
}

const THEMES: Record<Theme, {
  bg: string;
  cardBg: string;
  border: string;
  textMuted: string;
  text: string;
  colHeaderBg: string;
  flashBg: string;
  cardColors: Record<string, string>;
  call: { bg: string; border: string; number: string };
}> = {
  light: {
    bg: '#f5f5f0',
    cardBg: '#fff',
    border: '#e0ddd5',
    textMuted: '#8a8780',
    text: '#1a1a1a',
    colHeaderBg: '#eae8e2',
    flashBg: '#e6f5e6',
    cardColors: {
      waiting: '#dbeafe',
      called: '#fef3c7',
      in_progress: '#ede9fe',
      completed: '#dcfce7',
      cancelled: '#f5f5f4',
      no_show: '#fee2e2',
    },
    call: { bg: '#f0fdf4', border: '#bbf7d0', number: '#166534' },
  },
  dark: {
    bg: '#0a0a0a',
    cardBg: '#1a1a1a',
    border: '#333',
    textMuted: '#888',
    text: '#eee',
    colHeaderBg: '#222',
    flashBg: '#0a2a0a',
    cardColors: {
      waiting: '#1e3a5f',
      called: '#5c4a0e',
      in_progress: '#3b2f6e',
      completed: '#14532d',
      cancelled: '#292524',
      no_show: '#5c1a1a',
    },
    call: { bg: '#052e16', border: '#166534', number: '#4ade80' },
  },
};

function Card({ number, bg, border: bColor, textColor }: { number: string; bg: string; border: string; textColor: string }) {
  return (
    <View style={{ backgroundColor: bg, borderRadius: 8, padding: 10, marginBottom: 5, borderWidth: 1, borderColor: bColor }}>
      <ThemedText style={{ fontSize: 20, fontWeight: '700', color: textColor, textAlign: 'center' }}>{number}</ThemedText>
    </View>
  );
}

function ColumnHeader({ label, count, style }: { label: string; count: number; style: { bg: string; textMuted: string; text: string } }) {
  return (
    <View style={{ paddingVertical: 8, paddingHorizontal: 10, backgroundColor: style.bg, borderRadius: 6, marginBottom: 8 }}>
      <ThemedText style={{ fontSize: 11, fontWeight: '700', color: style.textMuted, textTransform: 'uppercase', letterSpacing: 1 }}>{label}</ThemedText>
      <ThemedText style={{ fontSize: 22, fontWeight: '700', color: style.text, marginTop: 2 }}>{count}</ThemedText>
    </View>
  );
}

export default function QueueMonitorScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const systemScheme = useColorScheme();
  const [queueName, setQueueName] = useState('');
  const [queueMode, setQueueMode] = useState<string>();
  const [monitorTheme, setMonitorTheme] = useState('auto');
  const monitorSoundRef = useRef('notification-announcement');
  const [loading, setLoading] = useState(true);
  const [callLog, setCallLog] = useState<{ ticketId: string; ticketNumber: string }[]>([]);
  const [flash, setFlash] = useState(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastCallTime = useRef<Map<string, string>>(new Map());
  const synced = useRef(false);

  const ticketFlow = queueMode !== undefined && getQueueModeConfig(queueMode).staffConsole === 'tickets';
  const { tickets } = useQueueTicketsRealtime(ticketFlow ? (id ?? '') : '');

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      getQueueById(id).then((q) => {
        if (q) {
          setQueueMode(q.mode ?? 'booking');
          setQueueName((q as Record<string, unknown>).name as string);
          setMonitorTheme((q as Record<string, unknown>).monitor_theme as string ?? 'auto');
          monitorSoundRef.current = (q as Record<string, unknown>).monitor_sound as string ?? 'notification-announcement';
        }
        setLoading(false);
      });
    }, [id]),
  );

  // Sync existing called/in_progress tickets into call log
  useEffect(() => {
    if (!id) return;
    if (synced.current) return;
    if (tickets.length === 0) return;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const existing = tickets
      .filter((t) => {
        if (t.status !== 'called' && t.status !== 'in_progress') return false;
        const d = t.slot_start ? new Date(t.slot_start) : (t.created_at ? new Date(t.created_at) : new Date(t.booking_time));
        d.setHours(0, 0, 0, 0);
        return d.getTime() === today.getTime();
      })
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    for (const t of existing) {
      if (t.status === 'called') lastCallTime.current.set(t.id, t.updated_at);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCallLog(existing.map((t) => ({ ticketId: t.id, ticketNumber: t.ticket_number ?? '—' })).slice(0, 50));
    synced.current = true;
  }, [id, tickets]);

  // Realtime subscription for new calls (sound + flash)
  useEffect(() => {
    if (!id || !ticketFlow) return;

    const channel = supabase
      .channel(`calls:${id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'tickets', filter: `queue_id=eq.${id}` },
        (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
          const newData = payload.new as Record<string, unknown>;
          const ticketId = newData.id as string;
          const status = newData?.status as string;
          const ts = newData.updated_at as string;

          if (status === 'called' && lastCallTime.current.get(ticketId) !== ts) {
            lastCallTime.current.set(ticketId, ts);
            const ticketNumber = (newData.ticket_number as string) ?? '—';
            setCallLog((prev) => [{ ticketId, ticketNumber }, ...prev].slice(0, 50));
            playCallSound(monitorSoundRef.current);
            setFlash(true);
            if (flashTimer.current) clearTimeout(flashTimer.current);
            flashTimer.current = setTimeout(() => setFlash(false), 2000);
          } else if (status !== 'called' && lastCallTime.current.has(ticketId)) {
            setCallLog((prev) => prev.filter((e) => e.ticketId !== ticketId));
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
      if (flashTimer.current) clearTimeout(flashTimer.current);
    };
  }, [id, ticketFlow]);

  const theme = resolveTheme(monitorTheme, systemScheme);
  const T = THEMES[theme];

  const waitingTickets = useMemo(
    () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      return tickets.filter((t) => {
        if (t.status !== 'waiting') return false;
        const d = t.slot_start ? new Date(t.slot_start) : (t.created_at ? new Date(t.created_at) : new Date(t.booking_time));
        d.setHours(0, 0, 0, 0);
        return d.getTime() === today.getTime();
      }).sort((a, b) => (a.position ?? 999) - (b.position ?? 999)).slice(0, 10);
    },
    [tickets],
  );

  const recentTickets = useMemo(
    () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      return tickets
        .filter((t) => {
          if (t.status !== 'in_progress' && t.status !== 'completed') return false;
          const d = t.slot_start ? new Date(t.slot_start) : (t.created_at ? new Date(t.created_at) : new Date(t.booking_time));
          d.setHours(0, 0, 0, 0);
          return d.getTime() === today.getTime();
        })
        .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
        .slice(0, 8);
    },
    [tickets],
  );

  if (queueMode !== undefined && getQueueModeConfig(queueMode).staffConsole === 'attendance') {
    return <Redirect href={lhref(`/monitor/${id}`) as any} />;
  }

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: T.bg }}>
        <ThemedView style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  const bgColor = flash ? T.flashBg : T.bg;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bgColor }}>
      <Stack.Screen options={{ title: queueName ? `${queueName} — Queue Monitor` : 'Queue Monitor', headerBackTitle: t('common.back') }} />

      <View style={{ flex: 1, flexDirection: 'row', padding: 4, gap: 4 }}>
        <View style={{ flex: 1 }}>
          <ColumnHeader label={t('queue.ticketStatus.waiting')} count={waitingTickets.length} style={{ bg: T.colHeaderBg, textMuted: T.textMuted, text: T.text }} />
          <ScrollView showsVerticalScrollIndicator={false}>
            {waitingTickets.map((tkt) => (
              <Card
                key={tkt.id}
                number={tkt.ticket_number ?? '—'}
                bg={T.cardColors.waiting}
                border={T.border}
                textColor={T.text}
              />
            ))}
          </ScrollView>
        </View>

        <View style={{ flex: 1 }}>
          <ColumnHeader label={t('queue.recent')} count={recentTickets.length} style={{ bg: T.colHeaderBg, textMuted: T.textMuted, text: T.text }} />
          <ScrollView showsVerticalScrollIndicator={false}>
            {recentTickets.map((tkt) => (
              <Card
                key={tkt.id}
                number={tkt.ticket_number ?? '—'}
                bg={T.cardColors[tkt.status] ?? T.border}
                border={T.border}
                textColor={T.text}
              />
            ))}
          </ScrollView>
        </View>

        <View style={{ flex: 1 }}>
          <ColumnHeader label={t('monitor.callLog')} count={callLog.length} style={{ bg: T.colHeaderBg, textMuted: T.textMuted, text: T.text }} />
          <ScrollView showsVerticalScrollIndicator={false}>
            {callLog.map((entry) => (
              <Card key={entry.ticketId} number={entry.ticketNumber} bg={T.call.bg} border={T.call.border} textColor={T.call.number} />
            ))}
          </ScrollView>
        </View>
      </View>
    </SafeAreaView>
  );
}
