import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { getQueueById } from '@/lib/api/queues';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { lhref } from '@/lib/i18n/href';
import { supabase } from '@/lib/supabase';
import { useQueueTicketsRealtime } from '@/hooks/use-queue-tickets-realtime';
import { QueueMonitorView } from '@/components/queue-monitor-view';
import { playCallSound } from '@/lib/sound';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';

export default function QueueMonitorScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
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

  const ticketFlow =
    queueMode !== undefined && getQueueModeConfig(queueMode).staffConsole === 'tickets';
  const { tickets } = useQueueTicketsRealtime(ticketFlow ? (id ?? '') : '');

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      getQueueById(id).then((q) => {
        if (q) {
          setQueueMode(q.mode ?? 'booking');
          setQueueName((q as Record<string, unknown>).name as string);
          setMonitorTheme(((q as Record<string, unknown>).monitor_theme as string) ?? 'auto');
          monitorSoundRef.current =
            ((q as Record<string, unknown>).monitor_sound as string) ?? 'notification-announcement';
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
        const d = t.slot_start
          ? new Date(t.slot_start)
          : t.created_at
            ? new Date(t.created_at)
            : new Date(t.booking_time);
        d.setHours(0, 0, 0, 0);
        return d.getTime() === today.getTime();
      })
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    for (const t of existing) {
      if (t.status === 'called') lastCallTime.current.set(t.id, t.updated_at);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCallLog(
      existing.map((t) => ({ ticketId: t.id, ticketNumber: t.ticket_number ?? '—' })).slice(0, 50),
    );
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

  const waitingTickets = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return tickets
      .filter((t) => {
        if (t.status !== 'waiting') return false;
        const d = t.slot_start
          ? new Date(t.slot_start)
          : t.created_at
            ? new Date(t.created_at)
            : new Date(t.booking_time);
        d.setHours(0, 0, 0, 0);
        return d.getTime() === today.getTime();
      })
      .sort((a, b) => (a.position ?? 999) - (b.position ?? 999))
      .slice(0, 10);
  }, [tickets]);

  const recentTickets = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return tickets
      .filter((t) => {
        if (t.status !== 'in_progress' && t.status !== 'completed') return false;
        const d = t.slot_start
          ? new Date(t.slot_start)
          : t.created_at
            ? new Date(t.created_at)
            : new Date(t.booking_time);
        d.setHours(0, 0, 0, 0);
        return d.getTime() === today.getTime();
      })
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
      .slice(0, 8);
  }, [tickets]);

  if (queueMode !== undefined && getQueueModeConfig(queueMode).staffConsole === 'attendance') {
    return <Redirect href={lhref(`/monitor/${id}`) as any} />;
  }

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1 }}>
        <ThemedView style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <QueueMonitorView
      queueName={queueName}
      monitorTheme={monitorTheme}
      flash={flash}
      waitingTickets={waitingTickets}
      recentTickets={recentTickets}
      callLog={callLog}
    />
  );
}
