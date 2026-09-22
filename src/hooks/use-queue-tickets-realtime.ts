import { useCallback, useEffect, useState } from 'react';

import { getQueueTickets } from '@/lib/api/tickets';
import { useQueueRealtimeSignal } from '@/hooks/use-queue-realtime';

type Ticket = import('@/types/database').Tables<'tickets'> & {
  profile?: { first_name: string | null; last_name: string | null } | null;
};

/**
 * Tickets of one queue, refetched whenever the backend signals a change on the
 * shared WS transport. Reads stay on PostgREST (RLS-filtered); the socket only
 * carries the "refetch" nudge.
 */
export function useQueueTicketsRealtime(queueId: string) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!queueId) return;
    const data = await getQueueTickets(queueId);
    setTickets(data as Ticket[]);
  }, [queueId]);

  useQueueRealtimeSignal(queueId, () => void refresh());

  useEffect(() => {
    if (!queueId) return;
    let cancelled = false;
    getQueueTickets(queueId)
      .then((data) => {
        if (!cancelled) {
          setTickets(data as Ticket[]);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [queueId]);

  return { tickets, loading, refresh };
}
