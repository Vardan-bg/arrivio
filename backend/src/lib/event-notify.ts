import { sql } from '../db';
import { emailCopy, normalizeEmailLocale } from './email-copy';
import { emailConfigured, formatInZone } from './email';
import { dispatchNotification } from './notify';

/** Booking cancellation notices. Attendance delivery is owned by the atomic
 * notification triggers and attendance-delivery worker, including guests. */

export type LifecycleEvent = 'ticket_cancelled';

/** Stored email locale of a user (English when unset). */
export async function profileLocale(userId: string): Promise<string> {
  const rows = await sql<{ locale: string | null }[]>`
    select locale from profiles where id = ${userId}`;
  return normalizeEmailLocale(rows[0]?.locale);
}

function whenText(startsAt: string, timezone: string | null, locale: string): string | null {
  return (
    formatInZone(startsAt, timezone ?? 'UTC', locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }) || null
  );
}

/**
 * One account holder: outbox row + immediate dispatch. The row is idempotent
 * (dedupe key), so a retried cancel cannot double-notify.
 */
export async function notifyUser(input: {
  type: LifecycleEvent;
  userId: string;
  title: string;
  content: string;
  data: Record<string, unknown>;
  dedupeKey: string;
  ticketId?: string | null;
}): Promise<void> {
  const hasPush =
    (
      await sql<{ token: string }[]>`
        select token from device_tokens where user_id = ${input.userId} limit 1`
    ).length > 0;
  // Push when a device exists, email when it does not (and email is wired) —
  // identical to the reminder channel rule.
  const channel = !hasPush && emailConfigured() ? 'email' : 'push';
  const inserted = await sql<{ id: string }[]>`
    insert into notifications (user_id, ticket_id, type, title, content, channel, dedupe_key, data)
    values (
      ${input.userId}, ${input.ticketId ?? null}, ${input.type},
      ${input.title}, ${input.content}, ${channel}, ${input.dedupeKey},
      ${JSON.stringify(input.data)}::jsonb
    )
    on conflict (dedupe_key) do nothing
    returning id`;
  if (!inserted[0]) return;
  await dispatchNotification({
    id: inserted[0].id,
    user_id: input.userId,
    channel,
    type: input.type,
    title: input.title,
    content: input.content,
    ticket_id: input.ticketId ?? null,
    data: input.data,
  });
}

/**
 * Tell the ticket owner that staff cancelled their booking. Self-cancel is
 * not notified (the customer did it themselves and sees the result).
 * Best-effort: a notification failure never fails the cancel itself.
 */
export async function notifyTicketCancelled(ticketId: string): Promise<void> {
  try {
    const rows = await sql<
      {
        user_id: string | null;
        queue_id: string;
        queue_name: string;
        slot_start: string | null;
        timezone: string | null;
      }[]
    >`
      select t.user_id, t.queue_id, q.name as queue_name, t.slot_start, q.timezone
      from tickets t
      join queues_with_content q on q.id = t.queue_id
      where t.id = ${ticketId}`;
    const row = rows[0];
    if (!row?.user_id) return;
    const locale = await profileLocale(row.user_id);
    const copy = emailCopy(locale);
    const when = row.slot_start ? whenText(row.slot_start, row.timezone, locale) : null;
    await notifyUser({
      type: 'ticket_cancelled',
      userId: row.user_id,
      title: copy.ticketCancelledTitle({ queue: row.queue_name }),
      content: copy.ticketCancelledContent({ queue: row.queue_name, when }),
      data: { type: 'ticket_cancelled', queueId: row.queue_id },
      dedupeKey: `ticket_cancelled:${ticketId}`,
      ticketId,
    });
  } catch (error) {
    console.warn(`ticket_cancelled notify failed for ${ticketId}`, error);
  }
}
