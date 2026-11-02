import { storage } from '@/lib/storage';
import { getCurrentLocale } from '@/lib/i18n/current';
import {
  recordAttendanceFunnelStep,
  type AttendanceFunnelSource,
  type AttendanceFunnelStep,
} from '@/lib/api/attendance';

const SESSION_KEY = 'attndio.funnel-session';
let cachedSession: string | null = null;

function randomSessionKey(): string {
  const cryptoObject = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (cryptoObject?.randomUUID) return cryptoObject.randomUUID();
  return `funnel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random()
    .toString(36)
    .slice(2)}`;
}

/** Stable per-browser funnel session. It contains no account or personal data. */
export async function funnelSessionKey(): Promise<string> {
  if (cachedSession) return cachedSession;
  try {
    const saved = await storage.get(SESSION_KEY);
    if (saved && saved.length >= 8) {
      cachedSession = saved;
      return saved;
    }
  } catch {
    /* Fall through to a new key. */
  }
  const created = randomSessionKey();
  cachedSession = created;
  try {
    await storage.set(SESSION_KEY, created);
  } catch {
    /* In-memory only; the server still deduplicates within this session. */
  }
  return created;
}

/** Fire-and-forget client beacon. Tracking must never break registration. */
export async function trackAttendanceFunnel(
  occurrenceId: string,
  step: AttendanceFunnelStep,
  source: AttendanceFunnelSource,
): Promise<void> {
  try {
    await recordAttendanceFunnelStep(occurrenceId, {
      step,
      source,
      sessionKey: await funnelSessionKey(),
      locale: getCurrentLocale(),
    });
  } catch {
    /* The funnel is an organizer aid, not part of the registration contract. */
  }
}
