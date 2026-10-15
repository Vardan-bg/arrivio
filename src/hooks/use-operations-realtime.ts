import { useEffect, useRef } from 'react';
import { getToken } from '@/lib/token-store';

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
/** One owner-authorized org signal covers shared workers, shifts and other queues. */
export function useOperationsRealtimeSignal(orgId: string | undefined, onSignal: () => void) {
  const handler = useRef(onSignal);
  useEffect(() => {
    handler.current = onSignal;
  });
  useEffect(() => {
    if (!orgId) return;
    let stopped = false;
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let pending: ReturnType<typeof setTimeout> | null = null;
    const signal = () => {
      if (!pending)
        pending = setTimeout(() => {
          pending = null;
          if (!stopped) handler.current();
        }, 50);
    };
    const connect = () => {
      if (stopped) return;
      try {
        ws = new WebSocket(`${API_URL.replace(/^http/, 'ws')}/ws`);
      } catch {
        retry = setTimeout(connect, 3000);
        return;
      }
      const connection = ws;
      connection.onopen = () => {
        void getToken()
          .then((token) => {
            if (token && !stopped && connection.readyState === WebSocket.OPEN)
              connection.send(JSON.stringify({ type: 'subscribe_operations', orgId, token }));
          })
          .catch(() => connection.close());
      };
      connection.onmessage = (event) => {
        try {
          const message = JSON.parse(String(event.data));
          if (message.type === 'operations' || message.type === 'subscribed_operations') signal();
        } catch {
          /* Ignore malformed signals. */
        }
      };
      connection.onclose = () => {
        if (!stopped) retry = setTimeout(connect, 3000);
      };
      connection.onerror = () => connection.close();
    };
    connect();
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      if (pending) clearTimeout(pending);
      ws?.close();
    };
  }, [orgId]);
}
