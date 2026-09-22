import type { TransactionSql } from 'postgres';

import { config } from '../config';
import { sql } from '../db';
import { bookTicketTx } from './booking';
import { getEntitlements } from './entitlements';
import { dispatchNotification } from './notify';

/**
 * Freed-slot alerts + subscriber range picker (J3).
 *
 * A consumer subscriber sets a WATCH: a contiguous range of slot instants they
 * would accept. When a booked slot frees up (`slot_releases`, written by the
 * `tickets_release_slot` trigger) the server opens a cascade of offers, FIFO by
 * watch age:
 *
 *   release → offer to the oldest watch covering the slot
 *             pending offer expires or is declined
 *               → offer to the next oldest watch covering the slot
 *                 nobody left → the slot stays open for everyone
 *
 * A "take a ticket now, swap later" user already holds a ticket: claiming an
 * offer moves their ticket to the freed slot and their old slot frees in turn
 * (the trigger enqueues that release, so it is offered to the next watcher).
 *
 * Every mutation runs under the same per-queue advisory lock as booking, so the
 * capacity/offer decisions cannot race. The partial unique index on
 * `slot_offers (queue_id, slot_start) where status='pending'` is the hard
 * guarantee that a slot is locked to one subscriber at a time.
 */

export type SlotWatch = {
  id: string;
  queue_id: string;
  user_id: string;
  range_start: string;
  range_end: string;
  auto_apply: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
};

export type SlotOffer = {
  id: string;
  queue_id: string;
  watch_id: string;
  user_id: string;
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

/** A pending offer holds the slot for this long before cascading. */
export const claimMinutes = config.freedSlotClaimMinutes;

export const ACTIVE_STATUSES = ['waiting', 'called', 'in_progress'] as const;

type Notify = {
  id: string;
  user_id: string;
  channel: string;
  title: string;
  content: string;
  ticket_id: string | null;
};

async function queueCapacity(tx: TransactionSql, queueId: string): Promise<number> {
  const rows = await tx<{ n: number }[]>`
    select greatest(get_queue_operator_count(${queueId}), 1)::int as n`;
  return Math.max(Number(rows[0]?.n ?? 1), 1);
}

async function takenAt(tx: TransactionSql, queueId: string, slotIso: string): Promise<number> {
  const rows = await tx<{ c: number }[]>`
    select count(*)::int as c from tickets
    where queue_id = ${queueId}
      and status::text in ${sql(ACTIVE_STATUSES)}
      and slot_start = ${slotIso}`;
  return rows[0]?.c ?? 0;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function getActiveWatch(queueId: string, userId: string): Promise<SlotWatch | null> {
  const rows = await sql<SlotWatch[]>`
    select * from slot_watches
    where queue_id = ${queueId} and user_id = ${userId} and active`;
  return rows[0] ?? null;
}

export type SlotOfferWithQueue = SlotOffer & { queue_name: string };

export async function listMyOffers(userId: string): Promise<SlotOfferWithQueue[]> {
  return sql<SlotOfferWithQueue[]>`
    select o.*, q.name as queue_name
    from slot_offers o
    join queues q on q.id = o.queue_id
    where o.user_id = ${userId} and o.status = 'pending'
    order by o.expires_at asc`;
}

/** Occupancy of the given slot instants: how full each already is. */
export async function getOccupancy(queueId: string, slots: string[]): Promise<Occupancy[]> {
  if (slots.length === 0) return [];
  const [capacityRows, counts] = await Promise.all([
    sql<{ n: number }[]>`select greatest(get_queue_operator_count(${queueId}), 1)::int as n`,
    sql<{ slot_start: string; c: number }[]>`
      select slot_start, count(*)::int as c from tickets
      where queue_id = ${queueId}
        and status::text in ${sql(ACTIVE_STATUSES)}
        and slot_start in ${sql(slots)}
      group by slot_start`,
  ]);
  const capacity = Math.max(Number(capacityRows[0]?.n ?? 1), 1);
  const countsBySlot = new Map(counts.map((r) => [new Date(r.slot_start).toISOString(), r.c]));
  return slots.map((s) => ({ slotStart: s, taken: countsBySlot.get(s) ?? 0, capacity }));
}

export type DayOccupancy = { day: string; taken: number };

/**
 * Active-ticket counts per calendar day (the caller supplies the day-start
 * instants). The day-level range picker uses this to grey out and detect fully
 * locked days without shipping every slot of a year-long horizon.
 */
export async function getDayOccupancy(queueId: string, days: string[]): Promise<DayOccupancy[]> {
  if (days.length === 0) return [];
  // Days are ISO instants (no commas), so a single joined text param + unnest
  // avoids the array/json parameter-typing traps postgres.js has here.
  const rows = await sql<{ day: string; taken: number }[]>`
    select d.day::timestamptz as day,
      (
        select count(*)::int from tickets t
        where t.queue_id = ${queueId}
          and t.status::text in ${sql(ACTIVE_STATUSES)}
          and t.slot_start >= d.day::timestamptz
          and t.slot_start < d.day::timestamptz + interval '1 day'
      ) as taken
    from unnest(string_to_array(${days.join(',')}, ',')) as d(day)`;
  return rows.map((r) => ({ day: new Date(r.day).toISOString(), taken: r.taken }));
}

/**
 * How contested the chosen range is: "users applied / selected slots". Applied
 * counts OTHER subscribers whose active watch overlaps the range — the people
 * competing for the same freed slots — so the picker can show the user they are
 * not alone and they can widen or move the range.
 */
export async function getDensity(
  queueId: string,
  userId: string,
  slots: string[],
): Promise<Density> {
  if (slots.length === 0) return { applied: 0, slots: 0, density: 0 };
  const first = slots[0];
  const last = slots[slots.length - 1];
  const rows = await sql<{ c: number }[]>`
    select count(*)::int as c from slot_watches
    where queue_id = ${queueId}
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

/**
 * Create or update the caller's active watch. Updating in place preserves the
 * original `created_at`, so FIFO position is earned by when the user first
 * applied, not by the last time they tweaked the range.
 */
export async function saveWatch(
  queueId: string,
  userId: string,
  rangeStart: Date,
  rangeEnd: Date,
  autoApply: boolean,
): Promise<SlotWatch> {
  const rows = await sql<SlotWatch[]>`
    insert into slot_watches (queue_id, user_id, range_start, range_end, auto_apply)
    values (${queueId}, ${userId}, ${rangeStart.toISOString()}, ${rangeEnd.toISOString()}, ${autoApply})
    on conflict (queue_id, user_id) where active
    do update set
      range_start = excluded.range_start,
      range_end = excluded.range_end,
      auto_apply = excluded.auto_apply,
      updated_at = now()
    returning *`;
  const watch = rows[0];
  if (!watch) throw new Error('slot watch upsert returned no row');
  return watch;
}

export async function deactivateWatch(queueId: string, userId: string): Promise<void> {
  await sql`
    update slot_watches set active = false, updated_at = now()
    where queue_id = ${queueId} and user_id = ${userId} and active`;
}

// ---------------------------------------------------------------------------
// Offer cascade
// ---------------------------------------------------------------------------

/**
 * Pick the oldest eligible watcher for a freed slot and lock it to them.
 * Assumes the per-queue advisory lock is held. Returns the created offer plus
 * the notification to dispatch after commit (null when nothing was enqueued).
 */
async function promoteNextLocked(
  tx: TransactionSql,
  queueId: string,
  slotIso: string,
  slotEndIso: string | null,
  now: Date,
): Promise<{ offer: SlotOffer; notify: Notify | null } | null> {
  if (new Date(slotIso) <= now) return null;

  const pending = await tx`select 1 from slot_offers
    where queue_id = ${queueId} and slot_start = ${slotIso} and status = 'pending' limit 1`;
  if (pending[0]) return null;

  const capacity = await queueCapacity(tx, queueId);
  if ((await takenAt(tx, queueId, slotIso)) >= capacity) return null;

  const candidates = await tx<SlotWatch[]>`
    select w.* from slot_watches w
    where w.queue_id = ${queueId}
      and w.active
      and w.range_start <= ${slotIso}
      and w.range_end >= ${slotIso}
      and not exists (
        select 1 from slot_offers o
        where o.queue_id = ${queueId} and o.slot_start = ${slotIso} and o.watch_id = w.id
      )
      and not exists (
        select 1 from tickets t
        where t.queue_id = ${queueId} and t.user_id = w.user_id
          and t.status::text in ${sql(ACTIVE_STATUSES)}
          and t.slot_start = ${slotIso}
      )
    order by w.created_at asc, w.id asc`;

  const queueRows = await tx<{ name: string }[]>`select name from queues where id = ${queueId}`;
  const queueName = queueRows[0]?.name ?? 'Queue';

  const expiresAt = new Date(now.getTime() + claimMinutes * 60_000);
  const time = new Date(slotIso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

  for (const watch of candidates) {
    const ent = await getEntitlements(watch.user_id, 'consumer');
    if (ent.features.freed_slots !== true) continue;

    const auto = watch.auto_apply && ent.features.freed_slots_auto === true;
    const inserted = await tx<SlotOffer[]>`
      insert into slot_offers
        (queue_id, watch_id, user_id, slot_start, slot_end, status, auto, expires_at)
      values
        (${queueId}, ${watch.id}, ${watch.user_id}, ${slotIso}, ${slotEndIso},
         'pending', ${auto}, ${expiresAt.toISOString()})
      returning *`;
    const offer = inserted[0];
    if (!offer) continue;

    const title = `${queueName} — slot freed`;
    const content = auto
      ? `A slot at ${time} opened and was claimed for you.`
      : `A slot at ${time} opened. Claim it before ${claimMinutes} minutes pass.`;
    const notified = await tx<{ id: string }[]>`
      insert into notifications (user_id, type, title, content, channel, dedupe_key)
      values (${watch.user_id}, 'freed_slot', ${title}, ${content}, 'push',
              ${`freed:${offer.id}`})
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
        }
      : null;

    return { offer, notify };
  }
  return null;
}

/**
 * Move the caller's ticket onto the offered slot (swap), or create one. The
 * offer is marked claimed so the booking capacity check no longer sees it as
 * reserved for someone else; the old slot's release is enqueued by the tickets
 * trigger and offered to the next watcher on the next pass.
 */
async function applyOfferLocked(
  tx: TransactionSql,
  offer: SlotOffer,
  watch: SlotWatch,
): Promise<void> {
  const existing = await tx<{ id: string }[]>`
    select id from tickets
    where queue_id = ${offer.queue_id} and user_id = ${offer.user_id}
      and status::text in ${sql(ACTIVE_STATUSES)}
    order by created_at asc limit 1`;

  if (existing[0]) {
    await tx`
      update tickets set
        slot_start = ${offer.slot_start},
        slot_end = ${offer.slot_end},
        check_in_deadline = ${offer.slot_start}
      where id = ${existing[0].id}`;
  } else {
    const booked = await bookTicketTx(tx, {
      queueId: offer.queue_id,
      userId: offer.user_id,
      assignmentId: null,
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

  // The watch is fulfilled: deactivating it stops the user being offered the
  // slot they just gave up in a swap (and any other slot).
  await tx`
    update slot_watches set active = false, updated_at = now()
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

/** Claim a pending offer: the caller's ticket is moved/created on the slot. */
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
      const promoted = await promoteNextLocked(tx, offer.queue_id, offer.slot_start, offer.slot_end, now);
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

/** Decline a pending offer; the slot cascades to the next watcher. */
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
    const promoted = await promoteNextLocked(tx, offer.queue_id, offer.slot_start, offer.slot_end, new Date());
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

/** Consume unprocessed slot releases: open the offer cascade for each. */
async function processReleases(now: Date): Promise<{ released: number; enqueued: number }> {
  const rows = await sql<{ id: string; queue_id: string; slot_start: string }[]>`
    select id, queue_id, slot_start from slot_releases
    where processed_at is null
    order by created_at asc
    limit 100`;

  let released = 0;
  let enqueued = 0;
  for (const release of rows) {
    const result = await sql.begin<{ notify: Notify | null; done: boolean }>(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${release.queue_id}, 0))`;
      const fresh = await tx<{ id: string }[]>`
        select id from slot_releases
        where queue_id = ${release.queue_id} and slot_start = ${release.slot_start}
          and processed_at is null
        limit 1`;
      if (!fresh[0]) return { done: true, notify: null };

      const slotEnd = await tx<{ slot_end: string | null }[]>`
        select slot_end from tickets
        where queue_id = ${release.queue_id} and slot_start = ${release.slot_start}
        order by updated_at desc limit 1`;
      const promoted = await promoteNextLocked(
        tx,
        release.queue_id,
        release.slot_start,
        slotEnd[0]?.slot_end ?? null,
        now,
      );
      await tx`
        update slot_releases set processed_at = now()
        where queue_id = ${release.queue_id} and slot_start = ${release.slot_start}
          and processed_at is null`;
      return { done: true, notify: promoted?.notify ?? null };
    });
    released += 1;
    if (result.notify) {
      await dispatchNotification(result.notify);
      enqueued += 1;
    }
  }
  return { released, enqueued };
}

/** Expire stale pending offers; each expiry cascades to the next watcher. */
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
      const promoted = await promoteNextLocked(tx, offer.queue_id, offer.slot_start, offer.slot_end, now);
      return promoted?.notify ?? null;
    });
    if (notify === null) continue;
    expired += 1;
    await dispatchNotification(notify);
    enqueued += 1;
  }
  return { expired, enqueued };
}

/** One pass: consume releases, expire stale offers, then deliver pushes. */
export async function runFreedSlotPass(now = new Date()): Promise<PassResult> {
  const rel = await processReleases(now);
  const exp = await expireOffers(now);
  return { released: rel.released, expired: exp.expired, enqueued: rel.enqueued + exp.enqueued };
}

let timer: ReturnType<typeof setInterval> | null = null;

/**
 * Start the freed-slot scheduler. The DB trigger notifies `arrivio_slot_freed`
 * the moment a slot is given up, so releases are handled immediately; the timer
 * is the safety net (and the only handler for offer expiry, which no event
 * announces).
 */
export function startFreedSlotScheduler(log: {
  info: (o: unknown, m?: string) => void;
  warn: (o: unknown, m?: string) => void;
}): void {
  if (timer) return;
  // A bulk cancellation fires one notify per freed slot; running a full pass per
  // notification would stampede the connection pool. Coalesce: at most one pass
  // runs at a time, with a single queued follow-up.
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
