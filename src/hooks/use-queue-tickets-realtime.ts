import { useCallback, useEffect, useRef, useState } from 'react';

import { getQueueTickets } from '@/lib/api/tickets';
import { supabase } from '@/lib/supabase';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';

type Ticket = import('@/types/database').Tables<'tickets'> & {
  profile?: { first_name: string | null; last_name: string | null } | null;
};

let instCounter = 0;

function isTicketRow(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && 'id' in v && 'queue_id' in v;
}

export function useQueueTicketsRealtime(queueId: string) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const instRef = useRef(++instCounter);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const refresh = useCallback(async () => {
    if (!queueId) return;
    const data = await getQueueTickets(queueId);
    setTickets(data as Ticket[]);
  }, [queueId]);

  useEffect(() => {
    if (!queueId) return;

    let cancelled = false;
    const inst = instRef.current;

    getQueueTickets(queueId).then((data) => {
      if (cancelled) return;
      setTickets(data as Ticket[]);
      setLoading(false);
    });

    const channel = supabase
      .channel(`tickets:${queueId}:${inst}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tickets', filter: `queue_id=eq.${queueId}` },
        (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
          if (payload.eventType === 'INSERT' && isTicketRow(payload.new)) {
            const inserted = payload.new as unknown as Ticket;
            setTickets((prev) => {
              if (prev.some((t) => t.id === inserted.id)) return prev;
              return [...prev, inserted];
            });
          } else if (payload.eventType === 'UPDATE' && isTicketRow(payload.new)) {
            const updated = payload.new as unknown as Ticket;
            setTickets((prev) => prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)));
          } else if (payload.eventType === 'DELETE' && isTicketRow(payload.old)) {
            const deleted = payload.old as unknown as Ticket;
            setTickets((prev) => prev.filter((t) => t.id !== deleted.id));
          }
        },
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [queueId]);

  return { tickets, loading, refresh };
}
