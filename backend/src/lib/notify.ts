import { config } from '../config';
import { sql } from '../db';
import { emailConfigured, notificationEmail, sendMail } from './email';
import { webUrl } from './urls';

/**
 * Notification delivery (J1). One seam for every channel:
 *
 *   push      → Expo Push API (works from Expo Go on a physical device)
 *   email     → Resend (used when the user has no device token, or when a row
 *               is explicitly enqueued with channel 'email')
 *   sms/whatsapp → no-op stub until a paid provider is chosen
 *
 * Reminders are written to the `notifications` outbox by the scheduler and
 * dispatched here. A row is only ever sent once (`dispatched_at`/`status`), and
 * the dedupe key makes enqueueing idempotent.
 */

export type Channel = 'push' | 'sms' | 'whatsapp' | 'email';

export type PushMessage = {
  token: string;
  title?: string | null;
  body: string;
  data?: Record<string, unknown>;
  /** Notification sound (bundled filename on iOS / raw resource on Android). */
  sound?: string;
  /** Android notification channel — required for a custom sound. */
  channelId?: string;
  /** Collapse in transit / replace the displayed notification (iOS + Android). */
  collapseId?: string;
  /** Replace the already-displayed notification on Android. */
  tag?: string;
};

type ExpoPushTicket = {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
};

/**
 * Send through Expo's push service. Batches at the API level are possible but
 * the scheduler sends one reminder at a time, so this stays simple.
 * Returns an error string on failure, null on success.
 */
export async function sendPush(message: PushMessage): Promise<string | null> {
  if (config.push.provider === 'noop') {
    // Dev without a device (or CI): record the attempt, send nothing.
    return null;
  }
  try {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: message.token,
        title: message.title ?? 'attnd.io',
        body: message.body,
        data: message.data ?? {},
        sound: message.sound ?? 'default',
        priority: 'high',
        ...(message.channelId ? { channelId: message.channelId } : {}),
        ...(message.collapseId ? { collapseId: message.collapseId } : {}),
        ...(message.tag ? { tag: message.tag } : {}),
      }),
    });
    if (!response.ok) {
      return `expo push HTTP ${response.status}`;
    }
    const json = (await response.json()) as { data?: ExpoPushTicket | ExpoPushTicket[] };
    const ticket = Array.isArray(json.data) ? json.data[0] : json.data;
    if (ticket?.status === 'error') {
      return ticket.message ?? ticket.details?.error ?? 'expo push rejected';
    }
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : 'expo push failed';
  }
}

/** SMS/WhatsApp fallback — intentionally inert until a provider is chosen. */
export async function sendSms(_to: string, _body: string): Promise<string | null> {
  if (config.sms.provider === 'noop') return null;
  return 'sms provider not configured';
}

export type DispatchResult = 'sent' | 'failed' | 'skipped';

/** Outbox rows written as a JSON string (older rows, or a double-encoded jsonb
 *  parameter) must not leak a string into the Expo `data` payload: spreading it
 *  produces one key per character and breaks tap routing. */
function notificationData(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/**
 * Deliver one enqueued notification row and record the outcome. Push goes to
 * every device token the user has; a user with no token is `skipped` (not an
 * error — they simply never registered a device).
 */
export async function dispatchNotification(row: {
  id: string;
  user_id: string;
  channel: string;
  title: string | null;
  content: string | null;
  ticket_id: string | null;
  data?: Record<string, unknown> | null;
  /** Notification kind; `freed_slot` gets the high-importance channel. */
  type?: string | null;
}): Promise<DispatchResult> {
  let error: string | null = null;
  let delivered = false;
  const data = notificationData(row.data);

  if (row.channel === 'push') {
    // `noop` is a dev/CI provider. It must not be recorded as a delivered
    // notification just because sendPush returns success without sending.
    if (config.push.provider === 'noop') {
      await mark(row.id, 'skipped', 'push provider disabled');
      return 'skipped';
    }
    const tokens = await sql<{ token: string }[]>`
      select token from device_tokens where user_id = ${row.user_id}`;
    if (tokens.length === 0) {
      await mark(row.id, 'skipped', 'no device token');
      return 'skipped';
    }
    const alarm = row.type === 'freed_slot';
    // One alert per offer: repeating pushes replace the displayed notification
    // instead of stacking a new one each time.
    const offerId = typeof data.offerId === 'string' ? data.offerId : null;
    const collapse = alarm && offerId ? `freed:${offerId}` : undefined;
    for (const { token } of tokens) {
      const err = await sendPush({
        token,
        title: row.title,
        body: row.content ?? '',
        data: {
          ...data,
          ...(row.ticket_id ? { ticketId: row.ticket_id } : {}),
        },
        // System default sound; the freed-slot channel is high-importance.
        sound: 'default',
        channelId: alarm ? config.freedSlotChannel : undefined,
        collapseId: collapse,
        tag: collapse,
      });
      if (err) {
        error = err;
      } else {
        delivered = true;
      }
    }
  } else if (row.channel === 'email') {
    if (!emailConfigured()) {
      await mark(row.id, 'skipped', 'email provider not configured');
      return 'skipped';
    }
    const owner = await sql<{ email: string | null; locale: string | null }[]>`
      select email, locale from profiles where id = ${row.user_id}`;
    const to = owner[0]?.email ?? null;
    if (!to) {
      await mark(row.id, 'skipped', 'no email address');
      return 'skipped';
    }
    const queueId = typeof data.queueId === 'string' ? data.queueId : null;
    let url = config.appWebUrl;
    const occurrenceId = typeof data.occurrenceId === 'string' ? data.occurrenceId : null;
    if (queueId) {
      const [queue] = await sql<{ default_locale: string | null }[]>`
        select default_locale from queues where id = ${queueId}`;
      url = webUrl(
        queue?.default_locale,
        occurrenceId ? `/events/${occurrenceId}` : `/queues/${queueId}`,
      );
    }
    const sent = await sendMail(
      notificationEmail({
        to,
        locale: owner[0]?.locale,
        title: row.title,
        content: row.content ?? '',
        url,
      }),
    );
    error = sent ? null : 'email send failed';
    delivered = sent;
  } else if (row.channel === 'sms' || row.channel === 'whatsapp') {
    const owner = await sql<{ phone: string | null }[]>`
      select phone from profiles where id = ${row.user_id}`;
    const phone = owner[0]?.phone ?? null;
    if (!phone) {
      await mark(row.id, 'skipped', 'no phone number');
      return 'skipped';
    }
    error = await sendSms(phone, row.content ?? '');
    delivered = !error;
  } else {
    await mark(row.id, 'skipped', `unsupported channel ${row.channel}`);
    return 'skipped';
  }

  if (delivered && !error) {
    await mark(row.id, 'sent', null);
    return 'sent';
  }
  await mark(row.id, 'failed', error ?? 'delivery failed');
  return 'failed';
}

async function mark(
  id: string,
  status: 'sent' | 'failed' | 'skipped',
  error: string | null,
): Promise<void> {
  await sql`
    update notifications set
      status = ${status},
      sent_error = ${error},
      dispatched_at = now(),
      sent_at = case when ${status} = 'sent' then now() else sent_at end
    where id = ${id}`;
}
