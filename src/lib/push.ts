import { Platform } from 'react-native';
import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { router } from 'expo-router';

import { apiFetch } from '@/lib/api-client';
import { lhref } from '@/lib/i18n/href';
import { getToken } from '@/lib/token-store';

/**
 * Client side of the push channel. This is the **native** implementation;
 * `push.web.ts` is a no-op stub. Splitting by platform keeps `expo-notifications`
 * (a native module with import-time side effects) out of the web bundle, where
 * it is unsupported and warns on every SSR render.
 *
 * Push reminders (J1): the backend owns the schedule; the client only registers
 * where to reach it. Expo Go on a physical device yields a real Expo push token;
 * web has none, and simulators/emulators cannot receive remote push, so both
 * are skipped quietly.
 *
 * The token is passed in explicitly when the caller already has it: right after
 * sign-in AsyncStorage may not have hydrated yet, and reading it again can
 * yield null — which sent an unauthenticated request and the backend answered
 * 401 (silently swallowed). Falls back to the store when not provided.
 */

const isPhysicalDevice = Constants.isDevice ?? true;

/** Must match the backend's FREED_SLOT_CHANNEL_ID default. */
export const FREED_SLOT_CHANNEL_ID = 'freed-slots';

/**
 * Android needs a high-importance channel for the freed-slot push to be loud
 * (the default channel is silent/short). No custom sound — the system default
 * sound is used. Safe to call repeatedly; create-only.
 */
export async function ensureAlarmChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(FREED_SLOT_CHANNEL_ID, {
      name: 'Freed-slot alerts',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 500, 250, 500, 250, 500],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  } catch (error) {
    console.warn('[push] alarm channel failed:', error instanceof Error ? error.message : error);
  }
}

async function getExpoToken(): Promise<string | null> {
  const projectId =
    (Constants.expoConfig as { extra?: { eas?: { projectId?: string } } } | null)?.extra?.eas
      ?.projectId ?? undefined;
  const tokenData = projectId
    ? await Notifications.getExpoPushTokenAsync({ projectId })
    : await Notifications.getExpoPushTokenAsync();
  return tokenData.data;
}

/** Ask for permission and register this device's Expo push token. */
export async function registerForPush(authToken?: string | null): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  if (!isPhysicalDevice) {
    console.warn('[push] skipped: not a physical device');
    return null;
  }
  await ensureAlarmChannel();
  try {
    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      status = requested.status;
    }
    if (status !== 'granted') {
      console.warn('[push] skipped: notification permission not granted');
      return null;
    }

    const expoToken = await getExpoToken();
    if (!expoToken) {
      console.warn('[push] skipped: no Expo push token');
      return null;
    }

    // Resolve the auth token at call time (not module load), and prefer the one
    // we were handed so an unhydrated store cannot produce a 401.
    const token = authToken ?? (await getToken());
    if (!token) {
      console.warn('[push] skipped: no auth token');
      return null;
    }

    await apiFetch('/api/device-tokens', {
      method: 'POST',
      token,
      body: { token: expoToken, platform: Platform.OS },
    });
    return expoToken;
  } catch (error) {
    // Best-effort, but never silent: a failed registration means reminders
    // cannot reach this device, and that must be diagnosable from the console.
    console.warn('[push] registration failed:', error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Show reminders as banners even while the app is open (J1); Expo hides
 * foreground notifications by default. Call once at app start.
 */
export function configureForegroundNotifications(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/** Open the screen a notification points at (currently freed-slot offers). */
function routeFromNotification(data: Record<string, unknown> | undefined | null): string | null {
  if (!data || data.type !== 'freed_slot' || typeof data.queueId !== 'string') return null;
  const assignment =
    typeof data.assignmentId === 'string' ? `?assignment=${data.assignmentId}` : '';
  return `${lhref('/queues/')}${data.queueId}/watch${assignment}`;
}

/** Route notification taps: while the app is running and on cold start. */
export function useNotificationRouting(): void {
  useEffect(() => {
    const open = (response: Notifications.NotificationResponse | null) => {
      const route = routeFromNotification(
        response?.notification.request.content.data as Record<string, unknown> | undefined,
      );
      if (route) router.push(route as never);
    };
    // Tapping while the app is running.
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    // Cold start: the tap that launched the app.
    void Notifications.getLastNotificationResponseAsync().then(open);
    return () => sub.remove();
  }, []);
}

/** Forget this device on sign-out so reminders stop reaching it. */
export async function unregisterPush(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const token = await getToken();
    const expoToken = await getExpoToken();
    if (!token || !expoToken) return;
    await apiFetch('/api/device-tokens', {
      method: 'DELETE',
      token,
      body: { token: expoToken },
    });
  } catch {
    // ignore
  }
}
