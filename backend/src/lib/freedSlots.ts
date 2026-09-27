import type { TransactionSql } from 'postgres';

import { config } from '../config';
import { sql } from '../db';
import { bookTicketTx } from './booking';
import { getEntitlements } from './entitlements';
import { dispatchNotification } from './notify';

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
  active: boolean;
  fulfilled_at: string | null;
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

export async function getActiveWatch(
  queueId: string,
  userId: string,
  assignmentId: string | null,
): Promise<SlotWatch | null> {
  const rows = await sql<SlotWatch[]>`
    select * from slot_watches
    where queue_id = ${queueId} and user_id = ${userId}
      and assignment_id is not distinct from ${assignmentId}
      and active`;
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

export type MyWatch = SlotWatch & { queue_name: string; assignment_name: string | null };

/** All active watches of a user (one per service), for the manage screen. */
export async function listMyWatches(userId: string): Promise<MyWatch[]> {
  return sql<MyWatch[]>`
    select w.*, q.name as queue_name, a.name as assignment_name
    from slot_watches w
    join queues q on q.id = w.queue_id
    left join queue_assignments a on a.id = w.assignment_id
    where w.user_id = ${userId} and w.active
    order by w.created_at desc`;
}

export async function listMyOffers(userId: string): Promise<SlotOfferWithQueue[]> {
  return sql<SlotOfferWithQueue[]>`
    select o.*, q.name as queue_name
    from slot_offers o
    join queues q on q.id = o.queue_id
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
  const cap = assignmentId
    ? Number(capacity[0]?.n ?? 0)
    : Math.max(Number(capacity[0]?.n ?? 1), 1);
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
  | { ok: true; watch: SlotWatch }
  | { ok: false; code: 'watch_limit'; error: string };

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
): Promise<SaveWatchResult> {
  const existing = await getActiveWatch(queueId, userId, assignmentId);
  if (!existing) {
    const used = await watchQuotaUsed(userId);
    if (used >= WATCHES_PER_MONTH) {
      return {
        ok: false,
        code: 'watch_limit',
        error: `You have used all ${WATCHES_PER_MONTH} freed-slot watches this month`,
      };
    }
  }
  const rows = await sql<SlotWatch[]>`
    insert into slot_watches (queue_id, user_id, assignment_id, range_start, range_end, auto_apply)
    values (${queueId}, ${userId}, ${assignmentId}, ${rangeStart.toISOString()}, ${rangeEnd.toISOString()}, ${autoApply})
    on conflict (queue_id, user_id, assignment_id) where active
    do update set
      range_start = excluded.range_start,
      range_end = excluded.range_end,
      auto_apply = excluded.auto_apply,
      updated_at = now()
    returning *`;
  const watch = rows[0];
  if (!watch) throw new Error('slot watch upsert returned no row');
  return { ok: true, watch };
}

export async function deactivateWatch(
  queueId: string,
  userId: string,
  assignmentId: string | null,
): Promise<void> {
  await sql`
    update slot_watches set active = false, updated_at = now()
    where queue_id = ${queueId} and user_id = ${userId}
      and assignment_id is not distinct from ${assignmentId}
      and active`;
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
      and not exists (
        select 1 from slot_offers o
        where o.queue_id = ${queueId} and o.slot_start = ${slotIso}
          and o.assignment_id is not distinct from ${assignmentId} and o.watch_id = w.id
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
    order by w.created_at asc, w.id asc`;

  const queueRows = await tx<{ name: string; slot_duration: number | null }[]>`
    select name, slot_duration from queues where id = ${queueId}`;
  const queueName = queueRows[0]?.name ?? 'Queue';
  const windowMin = windowMinutes(queueRows[0]?.slot_duration ?? null);

  const expiresAt = new Date(now.getTime() + windowMin * 60_000);
  const time = new Date(slotIso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

  for (const watch of candidates) {
    const ent = await getEntitlements(watch.user_id, 'consumer');
    if (ent.features.freed_slots !== true) continue;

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

    const title = `${queueName} — slot freed`;
    const content = auto
      ? `A slot at ${time} opened and was claimed for you.`
      : `A slot at ${time} opened. Claim it before ${windowMin} minutes pass.`;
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
              ${JSON.stringify(routeData)}::jsonb)
      on conflict (dedupe_key) do nothing
      returning id`;

    if (auto) {
      await applyOfferLocked(tx, offer, watch);
    }

    const notify: Notify | null = notified[0]
      ? {
          id: notified[0].id,
          user_id: watch.user_id,
          channel: 'push',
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

type Notify = {
  id: string;
  user_id: string;
  channel: string;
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
): Promise<void> {
  const existing = await tx<{ id: string }[]>`
    select id from tickets
    where queue_id = ${offer.queue_id} and user_id = ${offer.user_id}
      and status in ('waiting', 'called', 'in_progress')
    order by created_at asc limit 1`;

  if (existing[0]) {
    await tx`
      update tickets set
        assignment_id = ${offer.assignment_id},
        slot_start = ${offer.slot_start},
        slot_end = ${offer.slot_end},
        check_in_deadline = ${offer.slot_start}
      where id = ${existing[0].id}`;
  } else {
    const booked = await bookTicketTx(tx, {
      queueId: offer.queue_id,
      userId: offer.user_id,
      assignmentId: offer.assignment_id,
      slotStart: new Date(offer.slot_start),
      slotEnd: offer.slot_end ? new Date(offer.slot_end) : null,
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

export type OfferResult =
  | { ok: true }
  | { ok: false; code: 'not_found' | 'forbidden' | 'invalid_state'; error: string };

type ClaimOutcome =
  | { kind: 'not_found' }
  | { kind: 'forbidden' }
  | { kind: 'invalid_state' }
  | { kind: 'ok'; notify: Notify | null };

export async function claimOffer(userId: string, offerId: string): Promise<OfferResult> {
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
      const promoted = await promoteNextLocked(
        tx, offer.queue_id, offer.assignment_id, offer.slot_start, offer.slot_end, now,
      );
      return { kind: 'ok', notify: promoted?.notify ?? null };
    }

    const watchRows = await tx<SlotWatch[]>`select * from slot_watches where id = ${offer.watch_id}`;
    const watch = watchRows[0];
    if (!watch) return { kind: 'invalid_state' };

    await applyOfferLocked(tx, offer, watch);
    return { kind: 'ok', notify: null };
  });

  if (outcome.kind === 'not_found') return { ok: false, code: 'not_found', error: 'Offer not found' };
  if (outcome.kind === 'forbidden') return { ok: false, code: 'forbidden', error: 'Not your offer' };
  if (outcome.kind === 'invalid_state') {
    return { ok: false, code: 'invalid_state', error: 'Offer is no longer pending' };
  }
  if (outcome.notify) await dispatchNotification(outcome.notify);
  return { ok: true };
}

export async function declineOffer(userId: string, offerId: string): Promise<OfferResult> {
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

    await tx`update slot_offers set status = 'declined', resolved_at = now() where id = ${offer.id}`;
    const promoted = await promoteNextLocked(
      tx, offer.queue_id, offer.assignment_id, offer.slot_start, offer.slot_end, new Date(),
    );
    return { kind: 'ok', notify: promoted?.notify ?? null };
  });

  if (outcome.kind === 'not_found') return { ok: false, code: 'not_found', error: 'Offer not found' };
  if (outcome.kind === 'forbidden') return { ok: false, code: 'forbidden', error: 'Not your offer' };
  if (outcome.kind === 'invalid_state') {
    return { ok: false, code: 'invalid_state', error: 'Offer is no longer pending' };
  }
  if (outcome.notify) await dispatchNotification(outcome.notify);
  return { ok: true };
}

type PassResult = { released: number; expired: number; enqueued: number };

async function processReleases(now: Date): Promise<{ released: number; enqueued: number }> {
  const rows = await sql<{ id: string; queue_id: string; slot_start: string; assignment_id: string | null }[]>`
    select id, queue_id, slot_start, assignment_id from slot_releases
    where processed_at is null
    order by created_at asc
    limit 100`;

  let released = 0;
  let enqueued = 0;
  for (const release of rows) {
    const result = await sql.begin<{ notify: Notify | null }>(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${release.queue_id}, 0))`;
      const fresh = await tx<{ id: string }[]>`
        select id from slot_releases
        where queue_id = ${release.queue_id} and slot_start = ${release.slot_start}
          and assignment_id is not distinct from ${release.assignment_id}
          and processed_at is null
        limit 1`;
      if (!fresh[0]) return { notify: null };

      const slotEnd = await tx<{ slot_end: string | null }[]>`
        select slot_end from tickets
        where queue_id = ${release.queue_id} and slot_start = ${release.slot_start}
        order by updated_at desc limit 1`;
      const promoted = await promoteNextLocked(
        tx, release.queue_id, release.assignment_id, release.slot_start, slotEnd[0]?.slot_end ?? null, now,
      );
      await tx`
        update slot_releases set processed_at = now()
        where queue_id = ${release.queue_id} and slot_start = ${release.slot_start}
          and assignment_id is not distinct from ${release.assignment_id}
          and processed_at is null`;
      return { notify: promoted?.notify ?? null };
    });
    released += 1;
    if (result.notify) {
      await dispatchNotification(result.notify);
      enqueued += 1;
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
      const promoted = await promoteNextLocked(
        tx, offer.queue_id, offer.assignment_id, offer.slot_start, offer.slot_end, now,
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

export async function runFreedSlotPass(now = new Date()): Promise<PassResult> {
  const rel = await processReleases(now);
  const exp = await expireOffers(now);
  return { released: rel.released, expired: exp.expired, enqueued: rel.enqueued + exp.enqueued };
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
      if (result.released || result.expired || result.enqueued) {
        log.info(result, 'freed-slot pass');
      }
    } catch (error) {
      log.warn({ error }, 'freed-slot pass failed');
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
