import { useCallback, useEffect, useState } from 'react';

import { getQueueTickets } from '@/lib/api/tickets';
import { getToken } from '@/lib/token-store';

type Ticket = import('@/types/database').Tables<'tickets'> & {
 profile?: { first_name: string|null; last_name: string|null }|null;
};

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const WS_URL = `${API_URL.replace(/^http/, 'ws')}/ws`;

const RECONNECT_MS = 3000;

export function useQueueTicketsRealtime(queueId: string) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!queueId) return;
    const data = await getQueueTickets(queueId);
    setTickets(data as Ticket[]);
  }, [queueId]);

  useEffect(() => {
    if (!queueId) return;

    let cancelled = false;
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (cancelled) return;
      try {
        ws = new WebSocket(WS_URL);
      } catch {
        retry = setTimeout(connect, RECONNECT_MS);
        return;
      }
      ws.onopen = () => {
        getToken().then((token) => {
          if (token && ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'subscribe', queueId, token }));
          }
        });
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as { type?: string };
          if (msg.type === 'ticket') void refresh();
        } catch {
          // ignore malformed frames
        }
      };
      ws.onclose = () => {
        if (!cancelled) retry = setTimeout(connect, RECONNECT_MS);
      };
      ws.onerror = () => {
        try {
          ws?.close();
        } catch {
          // already closed
        }
      };
    };

    connect();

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
      if (retry) clearTimeout(retry);
      try {
        ws?.close();
      } catch {
        // already closed
      }
    };
  }, [queueId, refresh]);

  return { tickets, loading, refresh };
}