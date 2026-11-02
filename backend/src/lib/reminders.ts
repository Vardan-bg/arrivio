import { config } from '../config';
import { sql } from '../db';
import { emailConfigured, formatInZone } from './email';
import { emailCopy, normalizeEmailLocale } from './email-copy';
import { dispatchNotification } from './notify';
import { dispatchAttendancePending } from './attendance-delivery';
import { reportHeartbeat } from './heartbeat';

/**
 * Booking reminders (J1).
 *
 * A booking ticket has a `slot_start`; reminders fire at a fixed number of
 * minutes before it (`config.reminderOffsetsMinutes`, default 60/30/10). The
 * client cannot be trusted to run a timer while closed, so the backend scans:
 *
 *   scanAndSend()  — enqueue a reminder row for every booking inside an offset
 *                    window (idempotent via `dedupe_key`), then dispatch every
 *                    pending row.
 *
 * The scan window is slightly wider than the tick interval so a short restart
 * cannot skip a reminder; the dedupe key makes the extra width harmless.
 */

/** How often the scheduler runs. */
const TICK_MS = 60_000;
/** Reminder only for bookings that have not started/no-showed. */
const ACTIVE_STATUSES = ['waiting', 'called'] as const;

export type ReminderCandidate = {
  ticket_id: string;
  user_id: string;
  offset: number;
  slot_start: string;
  queue_name: string;
  client_name: string | null;
};

/**
 * Pure selection helper (exported for tests): given a ticket's slot start and
 * the configured offsets, which offsets are inside their firing window at
 * `now`? An offset fires during [slot - offset, slot - offset + window).
 */
export function dueOffsets(
  slotStart: Date,
  now: Date,
  offsets: number[],
  windowMinutes: number,
): number[] {
  return offsets.filter((offset) => {
    const fireAt = slotStart.getTime() - offset * 60_000;
    const delta = now.getTime() - fireAt;
    return delta >= 0 && delta < windowMinutes * 60_000;
  });
}

export async function enqueueDueReminders(now = new Date()): Promise<number> {
  const offsets = config.reminderOffsetsMinutes;
  if (offsets.length === 0) return 0;

  // Fetch bookings whose slot is within the widest offset, still active.
  const widest = Math.max(...offsets);
  const horizon = new Date(now.getTime() + (widest + 2) * 60_000).toISOString();

  const candidates = await sql<
    {
      id: string;
      user_id: string;
      slot_start: string;
      queue_id: string;
      queue_name: string;
      client_name: string | null;
      ahead: number;
      has_push: boolean;
      locale: string | null;
      timezone: string | null;
    }[]
  >`
    select
      t.id, t.user_id, t.slot_start, q.id as queue_id, q.name as queue_name, c.name as client_name,
      p.locale, q.timezone,
      exists(select 1 from device_tokens d where d.user_id = t.user_id) as has_push,
      (
        select count(*)::int from tickets a
        where a.queue_id = t.queue_id
          and a.status::text in ${sql(ACTIVE_STATUSES)}
          and a.id <> t.id
          and (a.position is not null and t.position is not null and a.position < t.position)
      ) as ahead
    from tickets t
    join queues_with_content q on q.id = t.queue_id
    left join clients c on c.id = t.client_id
    join profiles p on p.id = t.user_id
    where t.slot_start is not null
      and t.slot_start > ${now.toISOString()}
      and t.slot_start <= ${horizon}
      and t.status::text in ${sql(ACTIVE_STATUSES)}
      and t.payment_status <> 'refunded'
      and t.user_id is not null
      -- "Reminders before your booking" is sold with Personal (J9): only an
      -- active consumer plan that includes the flag receives booking reminders.
      and exists (
        select 1
        from account_subscriptions s
        join subscription_plans sp on sp.id = s.plan_id
        where s.owner_id = t.user_id
          and s.kind = 'consumer'
          and (s.expires_at is null or s.expires_at > now())
          and coalesce((sp.features ->> 'reminders')::boolean, false)
      )`;

  let inserted = 0;
  for (const c of candidates) {
    const slotStart = new Date(c.slot_start);
    const due = dueOffsets(slotStart, now, offsets, 2);
    if (due.length === 0) continue;
    // Content is built once in the recipient's language and shared by push and
    // the email fallback channel.
    const locale = normalizeEmailLocale(c.locale);
    const copy = emailCopy(locale);
    const time = formatInZone(slotStart.toISOString(), c.timezone ?? 'UTC', locale, {
      hour: '2-digit',
      minute: '2-digit',
    });
    for (const offset of due) {
      const dedupeKey = `booking:${c.id}:${offset}`;
      // Scheduled booking: the customer has a fixed slot, so the useful signal
      // is when to attend and how many people are still ahead — never a
      // suggestion to come at another time.
      const title = copy.reminderTitle({ queue: c.queue_name, offset });
      const content = copy.reminderContent({
        subject: copy.reminderSubjectBooking({ client: c.client_name }),
        time,
        ahead: copy.reminderAhead({ count: c.ahead }),
      });
      // No device token (or no push at all) → deliver by email instead of
      // dropping the reminder; push stays primary when a device is registered.
      const channel = !c.has_push && emailConfigured() ? 'email' : 'push';
      const result = await sql`
        insert into notifications (user_id, ticket_id, type, title, content, channel, dedupe_key, data)
        values (
          ${c.user_id}, ${c.id}, 'booking_reminder',
          ${title},
          ${content},
          ${channel}, ${dedupeKey}, ${sql.json({ type: 'booking_reminder', queueId: c.queue_id })}
        )
        on conflict (dedupe_key) do nothing
        returning id`;
      if (result[0]) inserted += 1;
    }
  }
  return inserted;
}

export async function dispatchPending(limit = 50): Promise<{ sent: number; failed: number }> {
  const rows = await sql<
    {
      id: string;
      user_id: string;
      channel: string;
      title: string | null;
      content: string | null;
      ticket_id: string | null;
      data: Record<string, unknown> | null;
    }[]
  >`
    select id, user_id, channel, title, content, ticket_id, data
    from notifications
    where status = 'pending'
      and attendance_registration_id is null
    order by created_at asc
    limit ${limit}`;

  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    const result = await dispatchNotification(row);
    if (result === 'sent') sent += 1;
    else if (result === 'failed') failed += 1;
  }
  return { sent, failed };
}

/** One scheduler pass: enqueue then dispatch. Exported for tests. */
export async function runReminderPass(now = new Date()): Promise<{
  enqueued: number;
  sent: number;
  failed: number;
}> {
  const enqueued = await enqueueDueReminders(now);
  const booking = await dispatchPending();
  const attendance = await dispatchAttendancePending(now);
  return {
    enqueued,
    sent: booking.sent + attendance.sent,
    failed: booking.failed + attendance.failed,
  };
}

let timer: ReturnType<typeof setInterval> | null = null;

/** Start the background scheduler. Idempotent. */
export function startReminderScheduler(log: {
  info: (o: unknown, m?: string) => void;
  warn: (o: unknown, m?: string) => void;
}): void {
  if (timer) return;
  const tick = async () => {
    try {
      const result = await runReminderPass();
      if (result.enqueued || result.sent || result.failed) {
        log.info(result, 'reminder pass');
      }
      reportHeartbeat('reminders');
    } catch (error) {
      log.warn({ error }, 'reminder pass failed');
      reportHeartbeat('reminders', 'fail');
    }
  };
  timer = setInterval(() => void tick(), TICK_MS);
  // Do not hold the event loop open on shutdown.
  if (typeof timer.unref === 'function') timer.unref();
  void tick();
}

export function stopReminderScheduler(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
