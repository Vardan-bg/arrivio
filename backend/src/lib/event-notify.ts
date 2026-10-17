import { sql } from '../db';
import { emailCopy, normalizeEmailLocale } from './email-copy';
import { emailConfigured, formatInZone, notificationEmail, sendMail } from './email';
import { dispatchNotification } from './notify';
import { webUrl } from './urls';

/**
 * Lifecycle notifications for organizer-driven changes the customer must hear
 * about (they are not looking at the app when it happens):
 *
 *   ticket_cancelled      — staff cancelled the customer's booking
 *   occurrence_cancelled  — the organizer called off one event date
 *   waitlist_promoted     — a spot opened and the next in line got it
 *
 * Account holders go through the `notifications` outbox (idempotent by
 * `dedupe_key`, dispatched immediately like freed-slot offers): push when a
 * device is registered, email otherwise — the same channel rule reminders
 * use. Guests have no account (no outbox, no push), so they get a direct
 * best-effort email in English: they have no stored locale. Title/content
 * are built once in the recipient's language and shared by both channels.
 */

export type LifecycleEvent = 'ticket_cancelled' | 'occurrence_cancelled' | 'waitlist_promoted';

/** The minimum occurrence shape a lifecycle email needs. */
export type NotifyOccurrence = {
  id: string;
  queueId: string;
  queueName: string;
  startsAt: string;
  timezone: string;
};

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

/** One guest (no account): direct best-effort email, no outbox row. */
export async function emailGuest(
  to: string | null,
  title: string,
  content: string,
  occurrence: NotifyOccurrence,
): Promise<void> {
  if (!to) return;
  await sendMail({
    kind: 'guest_lifecycle',
    ...notificationEmail({
      to,
      title,
      content,
      url: webUrl('en', `/events/${occurrence.id}`),
    }),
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

export type Registrant = { userId: string | null; guestEmail: string | null };

/**
 * Tell every active registrant that the organizer called off one date. Guest
 * rows get a direct email; account rows go through the outbox.
 *
 * The fan-out is synchronous (like every other dispatch site): each registrant
 * costs a few queries, so a very large date delays the organizer's cancel
 * response by seconds. Acceptable while venue capacity is bounded; revisit
 * with a background queue if event sizes grow.
 *
 * Best-effort: one failed recipient never fails the cancel or the rest.
 */
export async function notifyOccurrenceCancelled(
  occurrence: NotifyOccurrence,
  registrants: Registrant[],
): Promise<void> {
  for (const registrant of registrants) {
    try {
      if (registrant.userId) {
        const locale = await profileLocale(registrant.userId);
        const copy = emailCopy(locale);
        const when = whenText(occurrence.startsAt, occurrence.timezone, locale);
        await notifyUser({
          type: 'occurrence_cancelled',
          userId: registrant.userId,
          title: copy.occurrenceCancelledTitle({ event: occurrence.queueName }),
          content: copy.occurrenceCancelledContent({
            event: occurrence.queueName,
            when,
          }),
          data: {
            type: 'occurrence_cancelled',
            occurrenceId: occurrence.id,
            queueId: occurrence.queueId,
          },
          dedupeKey: `occurrence_cancelled:${occurrence.id}:${registrant.userId}`,
        });
      } else if (registrant.guestEmail) {
        // No account → English (no stored locale for guests).
        const copy = emailCopy('en');
        const when = whenText(occurrence.startsAt, occurrence.timezone, 'en');
        await emailGuest(
          registrant.guestEmail,
          copy.occurrenceCancelledTitle({ event: occurrence.queueName }),
          copy.occurrenceCancelledContent({ event: occurrence.queueName, when }),
          occurrence,
        );
      }
    } catch (error) {
      console.warn('occurrence_cancelled notify failed for one registrant', error);
    }
  }
}

/**
 * Tell a waitlisted registrant that a spot opened for them (FIFO promotion
 * after someone cancelled). Same channel split as occurrence cancel.
 * Best-effort: a notification failure never fails the promotion/cancel.
 */
export async function notifyWaitlistPromoted(
  occurrence: NotifyOccurrence,
  registration: { id: string; userId: string | null; guestEmail: string | null },
): Promise<void> {
  try {
    if (registration.userId) {
      const locale = await profileLocale(registration.userId);
      const copy = emailCopy(locale);
      const when = whenText(occurrence.startsAt, occurrence.timezone, locale);
      await notifyUser({
        type: 'waitlist_promoted',
        userId: registration.userId,
        title: copy.promotedTitle({ event: occurrence.queueName }),
        content: copy.promotedContent({ event: occurrence.queueName, when }),
        data: {
          type: 'waitlist_promoted',
          occurrenceId: occurrence.id,
          queueId: occurrence.queueId,
        },
        dedupeKey: `waitlist_promoted:${registration.id}`,
      });
    } else if (registration.guestEmail) {
      const copy = emailCopy('en');
      const when = whenText(occurrence.startsAt, occurrence.timezone, 'en');
      await emailGuest(
        registration.guestEmail,
        copy.promotedTitle({ event: occurrence.queueName }),
        copy.promotedContent({ event: occurrence.queueName, when }),
        occurrence,
      );
    }
  } catch (error) {
    console.warn(`waitlist_promoted notify failed for ${registration.id}`, error);
  }
}
