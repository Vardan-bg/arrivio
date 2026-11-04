import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { WS_URL } from '@/lib/api-url';
import { getToken } from '@/lib/token-store';

export type QueueSignal = 'ticket' | 'attendance' | 'shift' | 'reconnect';

const RECONNECT_MS = 3000;

/**
 * Subscribe to change signals for one queue over the backend WS.
 *
 * The server only ever pushes "something changed" for the queue (ticket /
 * attendance / shift events); the caller decides what to refetch. Subscription
 * acknowledgement and foreground/online events also refresh missed changes.
 * This is the shared
 * transport for every live screen, so the connection logic lives here once.
 * The callback is read through a ref, so a changing callback identity never
 * forces a reconnect.
 */
export function useQueueRealtimeSignal(
  queueId: string,
  onSignal: (kind?: QueueSignal) => void,
): void {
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
          if (msg.type === 'ticket' || msg.type === 'attendance' || msg.type === 'shift')
            handler.current(msg.type);
          else if (msg.type === 'subscribed') handler.current('reconnect');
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

    const refresh = () => {
      if (!cancelled) handler.current('reconnect');
    };
    const state = AppState.addEventListener('change', (value) => {
      if (value === 'active') refresh();
    });
    const visible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('online', refresh);
      document.addEventListener('visibilitychange', visible);
    }
    connect();

    return () => {
      state.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.removeEventListener('online', refresh);
        document.removeEventListener('visibilitychange', visible);
      }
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
