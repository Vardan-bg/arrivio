/**
 * Web stub for the push channel. Web has no Expo push token and
 * `expo-notifications` is not supported there, so every entry point is a no-op.
 * Splitting by platform keeps the native module (and its import-time side
 * effects/warnings) out of the web bundle entirely. The API mirrors `push.ts`;
 * keep the two in sync.
 */

/** Must match the backend's FREED_SLOT_CHANNEL_ID default. */
export const FREED_SLOT_CHANNEL_ID = 'freed-slots';

export async function ensureAlarmChannel(): Promise<void> {}

export async function registerForPush(_authToken?: string | null): Promise<string | null> {
  return null;
}

export async function unregisterPush(): Promise<void> {}

export function configureForegroundNotifications(): void {}

export function useNotificationRouting(): void {}
