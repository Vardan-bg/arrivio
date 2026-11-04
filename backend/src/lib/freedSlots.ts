import type { TransactionSql } from 'postgres';

import { config } from '../config';
import { sql } from '../db';
import { emailCopy, normalizeEmailLocale } from './email-copy';
import { formatInZone } from './email';
import { bookTicketTx } from './booking';
import { getEntitlements } from './entitlements';
import { dispatchNotification } from './notify';
import { closeStaleShifts } from './shifts';
import { reportHeartbeat } from './heartbeat';

/**
 * Freed-slot alerts + subscriber range picker (J3), scoped to a **service**.
 *
 * A consumer subscriber watches a range of slots *for one service* (leaf
 * assignment). When a booked slot frees up (`slot_releases`, written by the
 * `tickets_release_slot` trigger, carrying the freed ticket's assignment) the
 * server opens a cascade of offers to watchers of that service, FIFO by watch
 * age:
 *
 *   release → offer to the oldest watch for that service covering the slot
 *             pending offer expires or is declined
 *               → offer to the next oldest watch for that service
 *                 nobody left → the slot stays open for everyone
 *
 * The offer window is the **slot's duration** (one operator serves one slot):
 * for that window the slot is locked for the chosen subscriber, then it opens
 * to everyone. A claim moves the caller's ticket onto the freed slot (same
 * service) and marks the watch fulfilled.
 *
 * Every mutation runs under the same per-queue advisory lock as booking. The
 * partial unique index on `slot_offers (queue_id, slot_start, assignment_id)
 * where status='pending'` guarantees one live claim per service slot.
 */

export type SlotWatch = {
  id: string;
  queue_id: string;
  user_id: string;
  assignment_id: string | null;
  range_start: string;
  range_end: string;
  auto_apply: boolean;
  /** Opt-out of the repeating alarm while an offer is pending. */
  re_alert: boolean;
  active: boolean;
  fulfilled_at: string | null;
  /** Set when an offer expired unclaimed; the watch is inactive but still listed. */
  missed_at: string | null;
  /** FIFO key; a re-arm resets it so the watch rejoins at the tail. */
  armed_at: string;
  created_at: string;
  updated_at: string;
};

export type SlotOffer = {
  id: string;
  queue_id: string;
  watch_id: string;
  user_id: string;
  assignment_id: string | null;
  slot_start: string;
  slot_end: string | null;
  status: 'pending' | 'claimed' | 'declined' | 'expired';
  auto: boolean;
  offered_at: string;
  expires_at: string;
  resolved_at: string | null;
  /** Last time the (repeating) alarm push went out; drives the re-push. */
  last_notified_at: string | null;
};

export type Occupancy = { slotStart: string; taken: number; capacity: number };
export type Density = { applied: number; slots: number; density: number };

export const ACTIVE_STATUSES = ['waiting', 'called', 'in_progress'] as const;
/** Freed-slot watches a subscriber may consume per calendar month. */
export const WATCHES_PER_MONTH = 3;

function windowMinutes(queueSlotDuration: number | null): number {
  return queueSlotDuration && queueSlotDuration > 0
    ? queueSlotDuration
    : config.freedSlotClaimMinutes;
}

/** Capacity of a service = its operators; service-less queues use the queue. */
async function serviceCapacity(
  tx: TransactionSql,
  queueId: string,
  assignmentId: string | null,
): Promise<number> {
  if (assignmentId) {
    const rows = await tx<{ n: number }[]>`
      select get_assignment_operator_count(${assignmentId}) as n`;
    return Number(rows[0]?.n ?? 0);
  }
  const rows = await tx<{ n: number }[]>`
    select greatest(get_queue_operator_count(${queueId}), 1) as n`;
  return Math.max(Number(rows[0]?.n ?? 1), 1);
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** The user's watch for a service, active or missed (for the watch screen). */
export async function getWatch(
  queueId: string,
  userId: string,
  assignmentId: string | null,
): Promise<SlotWatch | null> {
  const rows = await sql<SlotWatch[]>`
    select * from slot_watches
    where queue_id = ${queueId} and user_id = ${userId}
      and assignment_id is not distinct from ${assignmentId}
      and (active or missed_at is not null)
    order by active desc, created_at desc
    limit 1`;
  return rows[0] ?? null;
}

/**
 * How much of the watch allowance this user has consumed. The allowance is
 * bound to the **subscription period** — from the day the consumer plan started
 * until it expires — not the calendar month, so a mid-month upgrade gets a full
 * allowance. (Falls back to the calendar month when no period is recorded.)
 */
export async function watchQuotaUsed(userId: string): Promise<number> {
  const rows = await sql<{ c: number }[]>`
    with period as (
      select started_at, expires_at
      from account_subscriptions
      where owner_id = ${userId} and kind = 'consumer'
    )
    select count(*)::int as c
    from slot_watches w
    where w.user_id = ${userId}
      and (w.active or w.fulfilled_at is not null)
      and w.created_at >= coalesce((select started_at from period), date_trunc('month', now()))
      and w.created_at < coalesce((select expires_at from period), now() + interval '100 years')`;
  return rows[0]?.c ?? 0;
}

export type SlotOfferWithQueue = SlotOffer & { queue_name: string };

export type MyWatch = SlotWatch & {
  queue_name: string;
  organization_name: string | null;
  assignment_name: string | null;
  /** Set while a freed slot is reserved for this watch (a pending offer). */
  offer_id: string | null;
  /** When the reserved slot's claim window ends (drives the card countdown). */
  offer_expires_at: string | null;
};

/** All active watches of a user (one per service), for the manage screen. */
export async function listMyWatches(userId: string): Promise<MyWatch[]> {
  return sql<MyWatch[]>`
    select w.*, q.name as queue_name, q.organization_name, a.name as assignment_name,
      o.id as offer_id, o.expires_at as offer_expires_at
    from slot_watches w
    join queues_with_content q on q.id = w.queue_id
    left join queue_assignments a on a.id = w.assignment_id
    left join slot_offers o on o.watch_id = w.id and o.status = 'pending'
    where w.user_id = ${userId}
      and (w.active or w.missed_at is not null)
      and w.range_end >= now()
    order by w.active desc, w.armed_at desc`;
}

export async function listMyOffers(userId: string): Promise<SlotOfferWithQueue[]> {
  return sql<SlotOfferWithQueue[]>`
    select o.*, q.name as queue_name
    from slot_offers o
    join queues_with_content q on q.id = o.queue_id
    where o.user_id = ${userId} and o.status = 'pending'
    order by o.expires_at asc`;
}

/** Occupancy of the given slot instants for one service. */
export async function getOccupancy(
  queueId: string,
  assignmentId: string | null,
  slots: string[],
): Promise<Occupancy[]> {
  if (slots.length === 0) return [];
  const [capacity, counts, reserved] = await Promise.all([
    assignmentId
      ? sql<{ n: number }[]>`select get_assignment_operator_count(${assignmentId}) as n`
      : sql<{ n: number }[]>`select greatest(get_queue_operator_count(${queueId}), 1) as n`,
    sql<{ slot_start: string; c: number }[]>`
      select slot_start, count(*)::int as c from tickets
      where queue_id = ${queueId}
        and status::text in ${sql(ACTIVE_STATUSES)}
        and assignment_id is not distinct from ${assignmentId}
        and slot_start in ${sql(slots)}
      group by slot_start`,
    // A slot held by a pending subscriber offer is unavailable to everyone else
    // for the offer window, so it counts as an occupied seat here too (the
    // offer holder still sees it as their active/highlighted cell).
    sql<{ slot_start: string; c: number }[]>`
      select slot_start, count(*)::int as c from slot_offers
      where queue_id = ${queueId}
        and status = 'pending'
        and assignment_id is not distinct from ${assignmentId}
        and slot_start in ${sql(slots)}
      group by slot_start`,
  ]);
  const cap = assignmentId ? Number(capacity[0]?.n ?? 0) : Math.max(Number(capacity[0]?.n ?? 1), 1);
  const bySlot = new Map(counts.map((r) => [new Date(r.slot_start).toISOString(), r.c]));
  const byReserved = new Map(reserved.map((r) => [new Date(r.slot_start).toISOString(), r.c]));
  return slots.map((s) => ({
    slotStart: s,
    taken: Math.min((bySlot.get(s) ?? 0) + (byReserved.get(s) ?? 0), cap),
    capacity: cap,
  }));
}

export type DayOccupancy = { day: string; taken: number };

/** Active-ticket counts per calendar day for one service. */
export async function getDayOccupancy(
  queueId: string,
  assignmentId: string | null,
  days: string[],
): Promise<DayOccupancy[]> {
  if (days.length === 0) return [];
  const rows = await sql<{ day: string; taken: number }[]>`
    select d.day::timestamptz as day,
      (
        select count(*)::int from tickets t
        where t.queue_id = ${queueId}
          and t.status::text in ${sql(ACTIVE_STATUSES)}
          and t.assignment_id is not distinct from ${assignmentId}
          and t.slot_start >= d.day::timestamptz
          and t.slot_start < d.day::timestamptz + interval '1 day'
      ) as taken
    from unnest(string_to_array(${days.join(',')}, ',')) as d(day)`;
  return rows.map((r) => ({ day: new Date(r.day).toISOString(), taken: r.taken }));
}

/** How contested the chosen range is, among watchers of the same service. */
export async function getDensity(
  queueId: string,
  userId: string,
  assignmentId: string | null,
  slots: string[],
): Promise<Density> {
  if (slots.length === 0) return { applied: 0, slots: 0, density: 0 };
  const first = slots[0];
  const last = slots[slots.length - 1];
  const rows = await sql<{ c: number }[]>`
    select count(*)::int as c from slot_watches
    where queue_id = ${queueId}
      and assignment_id is not distinct from ${assignmentId}
      and active
      and user_id <> ${userId}
      and range_start <= ${last}
      and range_end >= ${first}`;
  const applied = rows[0]?.c ?? 0;
  return { applied, slots: slots.length, density: slots.length ? applied / slots.length : 0 };
}

// ---------------------------------------------------------------------------
// Watch mutations
// ---------------------------------------------------------------------------

export type SaveWatchResult =
  { ok: true; watch: SlotWatch } | { ok: false; code: 'watch_limit'; error: string };

/**
 * Create or update the caller's active watch for one service. Updating in place
 * preserves `created_at`, so FIFO position and the monthly allowance are earned
 * by when the user first applied. A *new* watch (another service) consumes the
 * monthly allowance; cancelled watches and declined offers do not.
 */
export async function saveWatch(
  queueId: string,
  userId: string,
  assignmentId: string | null,
  rangeStart: Date,
  rangeEnd: Date,
  autoApply: boolean,
  reAlert: boolean,
): Promise<SaveWatchResult> {
  // Reuse the user's row for this service, active or not: an active alert is
  // edited in place (keeps its FIFO position); an inactive/missed one is
  // re-armed at the tail (armed_at = now()).
  const rows = await sql<SlotWatch[]>`
    select * from slot_watches
    where queue_id = ${queueId} and user_id = ${userId}
      and assignment_id is not distinct from ${assignmentId}
    order by active desc, created_at desc
    limit 1`;
  const existing = rows[0];

  if (!existing || !existing.active) {
    const used = await watchQuotaUsed(userId);
    if (used >= WATCHES_PER_MONTH) {
      return {
        ok: false,
        code: 'watch_limit',
        error: `You have used all ${WATCHES_PER_MONTH} freed-slot watches this month`,
      };
    }
  }

  if (existing) {
    const updated = existing.active
      ? await sql<SlotWatch[]>`
          update slot_watches set
            range_start = ${rangeStart.toISOString()},
            range_end = ${rangeEnd.toISOString()},
            auto_apply = ${autoApply},
            re_alert = ${reAlert},
            updated_at = now()
          where id = ${existing.id}
          returning *`
      : await sql<SlotWatch[]>`
          update slot_watches set
            range_start = ${rangeStart.toISOString()},
            range_end = ${rangeEnd.toISOString()},
            auto_apply = ${autoApply},
            re_alert = ${reAlert},
            active = true,
            missed_at = null,
            armed_at = now(),
            updated_at = now()
          where id = ${existing.id}
          returning *`;
    const watch = updated[0];
    if (!watch) throw new Error('slot watch update returned no row');
    return { ok: true, watch };
  }

  const inserted = await sql<SlotWatch[]>`
    insert into slot_watches (queue_id, user_id, assignment_id, range_start, range_end, auto_apply, re_alert)
    values (${queueId}, ${userId}, ${assignmentId}, ${rangeStart.toISOString()}, ${rangeEnd.toISOString()}, ${autoApply}, ${reAlert})
    returning *`;
  const watch = inserted[0];
  if (!watch) throw new Error('slot watch insert returned no row');
  return { ok: true, watch };
}

export async function deactivateWatch(
  queueId: string,
  userId: string,
  assignmentId: string | null,
): Promise<void> {
  const now = new Date();
  const notifies = await sql.begin<Notify[]>(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${queueId}, 0))`;

    // Remove = the user is done with this alert. Clear `missed_at` too, otherwise
    // a missed alert (active=false, missed_at set) stays listed forever (the list
    // filter is "active OR missed_at is not null").
    const watches = await tx<{ id: string }[]>`
      update slot_watches set active = false, missed_at = null, updated_at = now()
      where queue_id = ${queueId} and user_id = ${userId}
        and assignment_id is not distinct from ${assignmentId}
        and (active or missed_at is not null)
      returning id`;

    const out: Notify[] = [];
    for (const watch of watches) {
      // A pending offer belongs to this alert: removing the alert withdraws it.
      // Otherwise the slot stays locked to a user who stopped listening, and the
      // repeating alarm keeps re-pushing "slot still open" until it expires.
      const offers = await tx<SlotOffer[]>`
        update slot_offers set status = 'declined', resolved_at = now()
        where watch_id = ${watch.id} and status = 'pending'
        returning *`;
      for (const offer of offers) {
        // Drop the queued alarm so no further push goes out for this offer.
        await tx`
          update notifications set status = 'cancelled'
          where type = 'freed_slot' and dedupe_key = ${`freed:${offer.id}`}
            and status = 'pending'`;
        const promoted = await promoteNextLocked(
          tx,
          queueId,
          offer.assignment_id,
          offer.slot_start,
          offer.slot_end,
          now,
        );
        if (promoted?.notify) out.push(promoted.notify);
      }
    }
    // A promoted watcher may auto-claim and free their old slot → drain it now.
    out.push(...(await drainReleasesTx(tx, queueId, now)));
    return out;
  });

  for (const notify of notifies) await dispatchNotification(notify);
}

/** Turn the repeating alarm on/off for one alert (its pending offer). Returns
 * the watch, or null when it is not the caller's. */
export async function setWatchReAlert(
  userId: string,
  watchId: string,
  reAlert: boolean,
): Promise<SlotWatch | null> {
  const rows = await sql<SlotWatch[]>`
    update slot_watches
    set re_alert = ${reAlert}, updated_at = now()
    where id = ${watchId} and user_id = ${userId}
    returning *`;
  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// Offer cascade
// ---------------------------------------------------------------------------

/**
 * Pick the oldest eligible watcher of a service for a freed slot and lock it to
 * them. Assumes the per-queue advisory lock is held.
 */
async function promoteNextLocked(
  tx: TransactionSql,
  queueId: string,
  assignmentId: string | null,
  slotIso: string,
  slotEndIso: string | null,
  now: Date,
): Promise<{ offer: SlotOffer; notify: Notify | null } | null> {
  if (new Date(slotIso) <= now) return null;

  const pending = await tx`select 1 from slot_offers
    where queue_id = ${queueId} and slot_start = ${slotIso}
      and assignment_id is not distinct from ${assignmentId} and status = 'pending' limit 1`;
  if (pending[0]) return null;

  const capacity = await serviceCapacity(tx, queueId, assignmentId);
  if (capacity <= 0) return null;
  const taken = await tx<{ c: number }[]>`
    select count(*)::int as c from tickets
    where queue_id = ${queueId} and status in ('waiting', 'called', 'in_progress')
      and assignment_id is not distinct from ${assignmentId}
      and slot_start = ${slotIso}`;
  if ((taken[0]?.c ?? 0) >= capacity) return null;

  const candidates = await tx<SlotWatch[]>`
    select w.* from slot_watches w
    where w.queue_id = ${queueId}
      and w.assignment_id is not distinct from ${assignmentId}
      and w.active
      and w.range_start <= ${slotIso}
      and w.range_end >= ${slotIso}
      -- A watch is only excluded from a slot it was already offered *since its
      -- last arming* — so a re-armed watch can win the same slot again (at the tail).
      and not exists (
        select 1 from slot_offers o
        where o.queue_id = ${queueId} and o.slot_start = ${slotIso}
          and o.assignment_id is not distinct from ${assignmentId} and o.watch_id = w.id
          and o.offered_at >= w.armed_at
      )
      -- One live offer per watch: a watcher already holding an offer is skipped
      -- so a second freed slot goes to the next person in line, not the same one.
      and not exists (
        select 1 from slot_offers live
        where live.watch_id = w.id and live.status = 'pending'
      )
      and not exists (
        select 1 from tickets t
        where t.queue_id = ${queueId} and t.user_id = w.user_id
          and t.status in ('waiting', 'called', 'in_progress')
          and t.slot_start = ${slotIso}
      )
    order by w.armed_at asc, w.id asc`;

  const queueRows = await tx<
    { name: string; slot_duration: number | null; timezone: string | null }[]
  >`
    select name, slot_duration, timezone from queues_with_content where id = ${queueId}`;
  const queueName = queueRows[0]?.name ?? null;
  const windowMin = windowMinutes(queueRows[0]?.slot_duration ?? null);

  const expiresAt = new Date(now.getTime() + windowMin * 60_000);

  for (const watch of candidates) {
    const ent = await getEntitlements(watch.user_id, 'consumer');
    if (ent.features.freed_slots !== true) continue;

    // Content is built once in the watcher's language and shared by push and
    // the email fallback (reminders use the same rule).
    const localeRows = await tx<{ locale: string | null }[]>`
      select locale from profiles where id = ${watch.user_id}`;
    const copy = emailCopy(localeRows[0]?.locale);
    const time = formatInZone(
      slotIso,
      queueRows[0]?.timezone ?? 'UTC',
      normalizeEmailLocale(localeRows[0]?.locale),
      {
        hour: '2-digit',
        minute: '2-digit',
      },
    );

    const auto = watch.auto_apply && ent.features.freed_slots_auto === true;
    const inserted = await tx<SlotOffer[]>`
      insert into slot_offers
        (queue_id, watch_id, user_id, assignment_id, slot_start, slot_end, status, auto, expires_at)
      values
        (${queueId}, ${watch.id}, ${watch.user_id}, ${assignmentId}, ${slotIso}, ${slotEndIso},
         'pending', ${auto}, ${expiresAt.toISOString()})
      returning *`;
    const offer = inserted[0];
    if (!offer) continue;

    const title = copy.freedSlotTitle({ queue: queueName ?? copy.queueFallback });
    const content = auto
      ? copy.freedSlotAuto({ time })
      : copy.freedSlotManual({ time, windowMinutes: windowMin });
    // Routing data so tapping the push opens the watch screen (with the offer).
    const routeData = {
      type: 'freed_slot',
      queueId,
      assignmentId,
      offerId: offer.id,
    };
    const notified = await tx<{ id: string }[]>`
      insert into notifications (user_id, type, title, content, channel, dedupe_key, data)
      values (${watch.user_id}, 'freed_slot', ${title}, ${content}, 'push', ${`freed:${offer.id}`},
              ${sql.json(routeData)})
      on conflict (dedupe_key) do nothing
      returning id`;
    await tx`update slot_offers set last_notified_at = now() where id = ${offer.id}`;

    if (auto) {
      await applyOfferLocked(tx, offer, watch);
    }

    const notify: Notify | null = notified[0]
      ? {
          id: notified[0].id,
          user_id: watch.user_id,
          channel: 'push',
          type: 'freed_slot',
          title,
          content,
          ticket_id: null,
          data: routeData,
        }
      : null;
    return { offer, notify };
  }
  return null;
}

export type Notify = {
  id: string;
  user_id: string;
  channel: string;
  type: string;
  title: string;
  content: string;
  ticket_id: string | null;
  data: Record<string, unknown>;
};

/**
 * Move the caller's ticket onto the offered slot (same service), or create one.
 * The offer is marked claimed first so the booking capacity check no longer
 * sees it as reserved; the old slot's release is enqueued by the trigger and
 * offered to the next watcher. The watch is marked fulfilled.
 */
async function applyOfferLocked(
  tx: TransactionSql,
  offer: SlotOffer,
  watch: SlotWatch,
  target?: { start: Date; end: Date },
): Promise<void> {
  const start = target ? target.start : new Date(offer.slot_start);
  const end = target ? target.end : offer.slot_end ? new Date(offer.slot_end) : null;
  const slotStart = start.toISOString();
  const slotEnd = end ? end.toISOString() : null;

  const existing = await tx<{ id: string }[]>`
    select id from tickets
    where queue_id = ${offer.queue_id} and user_id = ${offer.user_id}
      and status in ('waiting', 'called', 'in_progress')
    order by created_at asc limit 1`;

  if (existing[0]) {
    await tx`
      update tickets set
        assignment_id = ${offer.assignment_id},
        slot_start = ${slotStart},
        slot_end = ${slotEnd},
        check_in_deadline = ${slotStart}
      where id = ${existing[0].id}`;
  } else {
    const booked = await bookTicketTx(tx, {
      queueId: offer.queue_id,
      userId: offer.user_id,
      assignmentId: offer.assignment_id,
      slotStart: start,
      slotEnd: end,
    });
    if (!booked.ok) {
      throw new Error(`claim booking failed: ${booked.error}`);
    }
  }

  await tx`
    update slot_offers set status = 'claimed', resolved_at = now()
    where id = ${offer.id}`;
  await tx`
    update slot_watches set active = false, fulfilled_at = now(), updated_at = now()
    where id = ${watch.id}`;
}

/**
 * Is a specific slot claimable as an override target (the user picked a slot
 * other than the reserved one)? Excludes the caller's own seat/offer.
 */
async function checkSlotBookable(
  tx: TransactionSql,
  queueId: string,
  assignmentId: string | null,
  slotIso: string,
  selfUserId: string,
): Promise<'ok' | 'slot_taken' | 'slot_reserved'> {
  const capacity = await serviceCapacity(tx, queueId, assignmentId);
  const taken = await tx<{ c: number }[]>`
    select count(*)::int as c from tickets
    where queue_id = ${queueId} and status in ('waiting', 'called', 'in_progress')
      and assignment_id is not distinct from ${assignmentId}
      and slot_start = ${slotIso} and user_id <> ${selfUserId}`;
  if ((taken[0]?.c ?? 0) >= capacity) return 'slot_taken';

  const reserved = await tx<{ id: string }[]>`
    select id from slot_offers
    where queue_id = ${queueId} and slot_start = ${slotIso}
      and assignment_id is not distinct from ${assignmentId}
      and status = 'pending' and user_id <> ${selfUserId}
    limit 1`;
  if (reserved[0]) return 'slot_reserved';
  return 'ok';
}

export type OfferResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | 'not_found'
        | 'forbidden'
        | 'invalid_state'
        | 'offer_expired'
        | 'slot_taken'
        | 'slot_reserved';
      error: string;
    };

type ClaimOutcome =
  | { kind: 'not_found' }
  | { kind: 'forbidden' }
  | { kind: 'invalid_state' }
  | { kind: 'slot_taken' }
  | { kind: 'slot_reserved' }
  | { kind: 'expired'; notifies: Notify[] }
  | { kind: 'ok'; notifies: Notify[] };

type DeclineOutcome =
  | { kind: 'not_found' }
  | { kind: 'forbidden' }
  | { kind: 'invalid_state' }
  | { kind: 'ok'; notifies: Notify[] };

export async function claimOffer(
  userId: string,
  offerId: string,
  target?: { start: Date; end: Date },
): Promise<OfferResult> {
  const outcome = await sql.begin<ClaimOutcome>(async (tx) => {
    const head = await tx<SlotOffer[]>`select * from slot_offers where id = ${offerId}`;
    const headOffer = head[0];
    if (!headOffer) return { kind: 'not_found' };
    if (headOffer.user_id !== userId) return { kind: 'forbidden' };

    await tx`select pg_advisory_xact_lock(hashtextextended(${headOffer.queue_id}, 0))`;
    const rows = await tx<SlotOffer[]>`select * from slot_offers where id = ${offerId} for update`;
    const offer = rows[0];
    if (!offer) return { kind: 'not_found' };
    if (offer.status !== 'pending') return { kind: 'invalid_state' };

    const now = new Date();
    if (new Date(offer.expires_at) <= now) {
      await tx`update slot_offers set status = 'expired', resolved_at = now() where id = ${offer.id}`;
      // The watcher missed it — end the watch (still listed as "missed", re-armable).
      await tx`update slot_watches set active = false, missed_at = now(), updated_at = now()
               where id = ${offer.watch_id} and active`;
      const promoted = await promoteNextLocked(
        tx,
        offer.queue_id,
        offer.assignment_id,
        offer.slot_start,
        offer.slot_end,
        now,
      );
      const drained = await drainReleasesTx(tx, offer.queue_id, now);
      return {
        kind: 'expired',
        notifies: [...(promoted?.notify ? [promoted.notify] : []), ...drained],
      };
    }

    const watchRows = await tx<
      SlotWatch[]
    >`select * from slot_watches where id = ${offer.watch_id}`;
    const watch = watchRows[0];
    if (!watch) return { kind: 'invalid_state' };

    // The user picked another open slot: book it and forfeit the reserved one —
    // the claim is still spent. Same slot → the normal claim path.
    if (target && target.start.toISOString() !== new Date(offer.slot_start).toISOString()) {
      const check = await checkSlotBookable(
        tx,
        offer.queue_id,
        offer.assignment_id,
        target.start.toISOString(),
        offer.user_id,
      );
      if (check !== 'ok') return { kind: check };
    }

    await applyOfferLocked(tx, offer, watch, target);
    // A swap moved the caller's ticket off its old slot → offer that slot in the
    // same commit (and cascade anything it auto-claims).
    const notifies = await drainReleasesTx(tx, offer.queue_id, now);
    return { kind: 'ok', notifies };
  });

  if (outcome.kind === 'not_found')
    return { ok: false, code: 'not_found', error: 'Offer not found' };
  if (outcome.kind === 'forbidden')
    return { ok: false, code: 'forbidden', error: 'Not your offer' };
  if (outcome.kind === 'invalid_state') {
    return { ok: false, code: 'invalid_state', error: 'Offer is no longer pending' };
  }
  if (outcome.kind === 'slot_taken')
    return { ok: false, code: 'slot_taken', error: 'That slot just filled up' };
  if (outcome.kind === 'slot_reserved')
    return { ok: false, code: 'slot_reserved', error: 'That slot is reserved for someone else' };
  for (const n of outcome.notifies) await dispatchNotification(n);
  if (outcome.kind === 'expired') {
    return { ok: false, code: 'offer_expired', error: 'This reservation expired' };
  }
  return { ok: true };
}

export async function declineOffer(userId: string, offerId: string): Promise<OfferResult> {
  const now = new Date();
  const outcome = await sql.begin<DeclineOutcome>(async (tx) => {
    const head = await tx<SlotOffer[]>`select * from slot_offers where id = ${offerId}`;
    const headOffer = head[0];
    if (!headOffer) return { kind: 'not_found' };
    if (headOffer.user_id !== userId) return { kind: 'forbidden' };

    await tx`select pg_advisory_xact_lock(hashtextextended(${headOffer.queue_id}, 0))`;
    const rows = await tx<SlotOffer[]>`select * from slot_offers where id = ${offerId} for update`;
    const offer = rows[0];
    if (!offer) return { kind: 'not_found' };
    if (offer.status !== 'pending') return { kind: 'invalid_state' };

    await tx`update slot_offers set status = 'declined', resolved_at = now() where id = ${offer.id}`;
    const promoted = await promoteNextLocked(
      tx,
      offer.queue_id,
      offer.assignment_id,
      offer.slot_start,
      offer.slot_end,
      now,
    );
    // The next watcher's offer may auto-claim and free a slot → drain it now.
    const drained = await drainReleasesTx(tx, offer.queue_id, now);
    return {
      kind: 'ok',
      notifies: [...(promoted?.notify ? [promoted.notify] : []), ...drained],
    };
  });

  if (outcome.kind === 'not_found')
    return { ok: false, code: 'not_found', error: 'Offer not found' };
  if (outcome.kind === 'forbidden')
    return { ok: false, code: 'forbidden', error: 'Not your offer' };
  if (outcome.kind === 'invalid_state') {
    return { ok: false, code: 'invalid_state', error: 'Offer is no longer pending' };
  }
  for (const n of outcome.notifies) await dispatchNotification(n);
  return { ok: true };
}

/**
 * Push a live offer's claim deadline out by one window (the queue's slot
 * duration), capped at the slot start. User-triggered from the watch screen —
 * gives a woken/returning user more time without extending the hold globally.
 */

/**
 * Offer the given candidate slots (client-computed for the watch range) to their
 * service's watchers, FIFO. Called when a watch is (re-)armed so an already-open
 * slot in range is offered at once instead of waiting for a fresh release.
 */
export async function searchOpenSlots(
  queueId: string,
  assignmentId: string | null,
  slots: string[],
): Promise<number> {
  if (slots.length === 0) return 0;
  const now = new Date();
  const q = await sql<{ slot_duration: number | null }[]>`
    select slot_duration from queues where id = ${queueId}`;
  const durMin = windowMinutes(q[0]?.slot_duration ?? null);

  let offered = 0;
  for (const iso of slots) {
    if (new Date(iso) <= now) continue;
    const slotEnd = new Date(new Date(iso).getTime() + durMin * 60_000).toISOString();
    const notify = await sql.begin<Notify | null>(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${queueId}, 0))`;
      const promoted = await promoteNextLocked(tx, queueId, assignmentId, iso, slotEnd, now);
      return promoted?.notify ?? null;
    });
    if (notify) {
      await dispatchNotification(notify);
      offered += 1;
    }
  }
  return offered;
}

type PassResult = {
  released: number;
  expired: number;
  enqueued: number;
  watchesExpired: number;
  repushed: number;
};

/**
 * Consume ONE pending release inside the caller's transaction: offer the freed
 * slot to the FIFO watcher (if any) and mark the release processed. Runs in the
 * SAME transaction as the change that freed the slot, so it is never observably
 * open to the public. Returns the push to dispatch after commit.
 */
export async function promoteReleaseTx(
  tx: TransactionSql,
  queueId: string,
  slotStart: string,
  assignmentId: string | null,
  now: Date,
): Promise<Notify | null> {
  await tx`select pg_advisory_xact_lock(hashtextextended(${queueId}, 0))`;
  const fresh = await tx<{ id: string }[]>`
    select id from slot_releases
    where queue_id = ${queueId} and slot_start = ${slotStart}
      and assignment_id is not distinct from ${assignmentId}
      and processed_at is null
    limit 1`;
  if (!fresh[0]) return null;

  const slotEnd = await tx<{ slot_end: string | null }[]>`
    select slot_end from tickets
    where queue_id = ${queueId} and slot_start = ${slotStart}
    order by updated_at desc limit 1`;
  const promoted = await promoteNextLocked(
    tx,
    queueId,
    assignmentId,
    slotStart,
    slotEnd[0]?.slot_end ?? null,
    now,
  );
  await tx`
    update slot_releases set processed_at = now()
    where queue_id = ${queueId} and slot_start = ${slotStart}
      and assignment_id is not distinct from ${assignmentId}
      and processed_at is null`;
  return promoted?.notify ?? null;
}

/**
 * Drain a queue's pending releases inside the caller's transaction, so every
 * freed slot is offered (or left open) in the SAME commit as the change that
 * freed it. Loops because a promotion can itself free a slot (a claim that
 * swaps); bounded by `cap` — the async pass finishes any remainder.
 */
export async function drainReleasesTx(
  tx: TransactionSql,
  queueId: string,
  now: Date,
  cap = 10,
): Promise<Notify[]> {
  const notifies: Notify[] = [];
  for (let i = 0; i < cap; i++) {
    const rows = await tx<{ slot_start: string; assignment_id: string | null }[]>`
      select slot_start, assignment_id from slot_releases
      where queue_id = ${queueId} and processed_at is null
      order by created_at asc
      limit 1`;
    const release = rows[0];
    if (!release) break;
    const notify = await promoteReleaseTx(
      tx,
      queueId,
      release.slot_start,
      release.assignment_id,
      now,
    );
    if (notify) notifies.push(notify);
  }
  return notifies;
}

async function processReleases(now: Date): Promise<{ released: number; enqueued: number }> {
  // Safety net for the synchronous drain (retries / paths not wired yet):
  // process in rounds so a release that a promotion itself creates is handled in
  // the same pass.
  let released = 0;
  let enqueued = 0;
  for (let round = 0; round < 5; round++) {
    const rows = await sql<
      { queue_id: string; slot_start: string; assignment_id: string | null }[]
    >`
      select queue_id, slot_start, assignment_id from slot_releases
      where processed_at is null
      order by created_at asc
      limit 100`;
    if (rows.length === 0) break;
    for (const release of rows) {
      const notify = await sql.begin((tx) =>
        promoteReleaseTx(tx, release.queue_id, release.slot_start, release.assignment_id, now),
      );
      released += 1;
      if (notify) {
        await dispatchNotification(notify);
        enqueued += 1;
      }
    }
  }
  return { released, enqueued };
}

async function expireOffers(now: Date): Promise<{ expired: number; enqueued: number }> {
  const stale = await sql<{ id: string }[]>`
    select id from slot_offers
    where status = 'pending' and expires_at <= ${now.toISOString()}
    order by expires_at asc
    limit 100`;

  let expired = 0;
  let enqueued = 0;
  for (const { id } of stale) {
    const notify = await sql.begin<Notify | null>(async (tx) => {
      const head = await tx<SlotOffer[]>`select * from slot_offers where id = ${id}`;
      const headOffer = head[0];
      if (!headOffer) return null;
      await tx`select pg_advisory_xact_lock(hashtextextended(${headOffer.queue_id}, 0))`;
      const rows = await tx<SlotOffer[]>`select * from slot_offers where id = ${id} for update`;
      const offer = rows[0];
      if (!offer || offer.status !== 'pending') return null;
      await tx`update slot_offers set status = 'expired', resolved_at = now() where id = ${offer.id}`;
      // The watcher missed it — end the watch (stays listed as "missed").
      await tx`update slot_watches set active = false, missed_at = now(), updated_at = now()
               where id = ${offer.watch_id} and active`;
      const promoted = await promoteNextLocked(
        tx,
        offer.queue_id,
        offer.assignment_id,
        offer.slot_start,
        offer.slot_end,
        now,
      );
      return promoted?.notify ?? null;
    });
    if (notify === null) continue;
    expired += 1;
    await dispatchNotification(notify);
    enqueued += 1;
  }
  return { expired, enqueued };
}

/**
 * Deactivate unfulfilled watches whose range has fully passed — no slot inside
 * it can free anymore. This also returns their monthly quota (a watch only
 * counts while active or once fulfilled).
 */
async function expireWatches(now: Date): Promise<number> {
  const rows = await sql<{ id: string }[]>`
    update slot_watches
    set active = false, updated_at = now()
    where active and range_end < ${now.toISOString()}
    returning id`;
  return rows.length;
}

/**
 * Re-send the alarm for offers still pending: every pair of the pass re-enqueues
 * the push (new dedupe key) until the offer is claimed/declined/expired. This is
 * what makes the alert a repeating alarm instead of a single beep.
 */
async function repushOffers(now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - config.freedSlotRepushMinutes * 60_000).toISOString();
  const due = await sql<(SlotOffer & { queue_name: string })[]>`
    select o.*, q.name as queue_name
    from slot_offers o
    join queues_with_content q on q.id = o.queue_id
    join slot_watches w on w.id = o.watch_id
    where o.status = 'pending'
      and w.active
      and w.re_alert and not w.auto_apply
      and (o.last_notified_at is null or o.last_notified_at <= ${cutoff})
      and o.expires_at > ${now.toISOString()}
    order by o.last_notified_at asc nulls first
    limit 50`;

  let enqueued = 0;
  for (const offer of due) {
    const time = new Date(offer.slot_start).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const title = `${offer.queue_name} — slot still open`;
    const content = `A slot at ${time} is still available. Claim it now.`;
    const routeData = {
      type: 'freed_slot',
      queueId: offer.queue_id,
      assignmentId: offer.assignment_id,
      offerId: offer.id,
    };
    // Re-check under the queue lock: removing the alert / declining the offer
    // after the `due` read must not still produce a "slot still open" push.
    const inserted = await sql.begin<{ id: string } | null>(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${offer.queue_id}, 0))`;
      const fresh = await tx<
        { status: string; active: boolean; re_alert: boolean; expires_at: string }[]
      >`
        select o.status, w.active, w.re_alert, o.expires_at
        from slot_offers o
        join slot_watches w on w.id = o.watch_id
        where o.id = ${offer.id} for update of o`;
      const current = fresh[0];
      if (
        !current ||
        current.status !== 'pending' ||
        !current.active ||
        !current.re_alert ||
        new Date(current.expires_at) <= now
      ) {
        return null;
      }
      // Re-queue the SAME notification row (one per offer) rather than inserting
      // a new one each time; combined with the push collapse/tag, repeats replace
      // the displayed alert instead of spamming the tray.
      const rows = await tx<{ id: string }[]>`
        insert into notifications (user_id, type, title, content, channel, dedupe_key, data)
        values (${offer.user_id}, 'freed_slot', ${title}, ${content}, 'push',
                ${`freed:${offer.id}`}, ${sql.json(routeData)})
        on conflict (dedupe_key) do update set
          status = 'pending', dispatched_at = null, sent_error = null,
          title = excluded.title, content = excluded.content, data = excluded.data
        returning id`;
      await tx`update slot_offers set last_notified_at = now() where id = ${offer.id}`;
      return rows[0] ?? null;
    });
    if (inserted) {
      await dispatchNotification({
        id: inserted.id,
        user_id: offer.user_id,
        channel: 'push',
        type: 'freed_slot',
        title,
        content,
        ticket_id: null,
        data: routeData,
      });
      enqueued += 1;
    }
  }
  return enqueued;
}

export async function runFreedSlotPass(now = new Date()): Promise<PassResult> {
  const rel = await processReleases(now);
  const exp = await expireOffers(now);
  const watchesExpired = await expireWatches(now);
  const repushed = await repushOffers(now);
  return {
    released: rel.released,
    expired: exp.expired,
    enqueued: rel.enqueued + exp.enqueued,
    watchesExpired,
    repushed,
  };
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startFreedSlotScheduler(log: {
  info: (o: unknown, m?: string) => void;
  warn: (o: unknown, m?: string) => void;
}): void {
  if (timer) return;
  let running = false;
  let queued = false;
  const tick = async () => {
    if (running) {
      queued = true;
      return;
    }
    running = true;
    try {
      const result = await runFreedSlotPass();
      const shiftsClosed = await closeStaleShifts();
      if (shiftsClosed) log.info({ shiftsClosed }, 'stale shifts closed');
      if (
        result.released ||
        result.expired ||
        result.enqueued ||
        result.watchesExpired ||
        result.repushed
      ) {
        log.info(result, 'freed-slot pass');
      }
      reportHeartbeat('freedSlots');
    } catch (error) {
      log.warn({ error }, 'freed-slot pass failed');
      reportHeartbeat('freedSlots', 'fail');
    } finally {
      running = false;
      if (queued) {
        queued = false;
        void tick();
      }
    }
  };
  timer = setInterval(() => void tick(), 30_000);
  if (typeof timer.unref === 'function') timer.unref();
  void sql.listen('arrivio_slot_freed', () => void tick());
  void tick();
}

export function stopFreedSlotScheduler(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
