import { useEffect, useRef } from 'react';

import { getToken } from '@/lib/token-store';

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const WS_URL = `${API_URL.replace(/^http/, 'ws')}/ws`;

const RECONNECT_MS = 3000;

/**
 * Subscribe to change signals for one queue over the backend WS.
 *
 * The server only ever pushes "something changed" for the queue (ticket /
 * attendance events); the caller decides what to refetch. This is the shared
 * transport for every live screen, so the connection logic lives here once.
 * The callback is read through a ref, so a changing callback identity never
 * forces a reconnect.
 */
export function useQueueRealtimeSignal(queueId: string, onSignal: () => void): void {
  const handler = useRef(onSignal);
  useEffect(() => {
    handler.current = onSignal;
  });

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
          if (msg.type === 'ticket' || msg.type === 'attendance') handler.current();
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

    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
      try {
        ws?.close();
      } catch {
        // already closed
      }
    };
  }, [queueId]);
}
