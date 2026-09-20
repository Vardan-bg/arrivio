import { useEffect } from 'react';

import { getToken } from '@/lib/token-store';

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const WS_URL = `${API_URL.replace(/^http/, 'ws')}/ws`;
const RECONNECT_MS = 3000;

export function useAttendanceRealtime(queueId: string, onChange: () => void) {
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
          const message = JSON.parse(String(event.data)) as { type?: string };
          if (message.type === 'attendance') onChange();
        } catch {
          // Ignore malformed frames.
        }
      };
      ws.onclose = () => {
        if (!cancelled) retry = setTimeout(connect, RECONNECT_MS);
      };
      ws.onerror = () => {
        try {
          ws?.close();
        } catch {
          // Already closed.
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
        // Already closed.
      }
    };
  }, [queueId, onChange]);
}
