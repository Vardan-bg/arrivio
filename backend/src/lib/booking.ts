import type { TransactionSql } from 'postgres';

import { sql } from '../db';

export type TicketRow = {
  id: string;
  queue_id: string;
  user_id: string | null;
  position: number | null;
  status: string;
  ticket_number: string | null;
  confirmation_code: string | null;
  assignment_id: string | null;
  client_id: string | null;
  client_paid: boolean | null;
  slot_start: string | null;
  slot_end: string | null;
  check_in_deadline: string | null;
  booking_time: string;
  created_at: string;
  updated_at: string;
};

export type BookTicketInput = {
  queueId: string;
  userId: string | null;
  assignmentId?: string | null;
  slotStart?: Date | null;
  slotEnd?: Date | null;
  /** J4: booking made by a Pro on behalf of one of their clients. */
  clientId?: string | null;
};

export type BookTicketResult =
  | { ok: true; ticket: TicketRow }
  | {
      ok: false;
      code:
        | 'past_slot'
        | 'active_ticket'
        | 'slot_full'
        | 'slot_reserved'
        | 'unstaffed'
        | 'wrong_mode'
        | 'failed';
      error: string;
    };

function makeConfirmationCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

/**
 * Server-side port of the client bookTicket (src/lib/api/tickets.ts), made
 * atomic. Must be called INSIDE a transaction (postgres.js `sql.begin`).
 * A per-queue advisory lock serializes concurrent bookings so the capacity
 * and ticket-number checks cannot race (the client version could overbook
 * under concurrency).
 */
export async function bookTicketTx(tx: TransactionSql, input: BookTicketInput): Promise<BookTicketResult> {
  const { queueId, userId, assignmentId = null, slotStart = null, slotEnd = null, clientId = null } = input;

  if (slotStart && slotStart <= new Date()) {
    return { ok: false, code: 'past_slot', error: 'Cannot book a slot in the past' };
  }

  // Serialize bookings for this queue within the transaction.
  await tx`select pg_advisory_xact_lock(hashtextextended(${queueId}, 0))`;

  // Attendance/RSVP queues have no tickets; they accept RSVPs only. Guarded
  // here (the single booking chokepoint) so every path — book, walk-in,
  // mock-pay — refuses consistently.
  const queueMode = await tx<{ mode: string }[]>`select mode from queues where id = ${queueId}`;
  if (queueMode[0]?.mode === 'attendance') {
    return {
      ok: false,
      code: 'wrong_mode',
      error: 'This queue only accepts registrations',
    };
  }

  // Double-booking prevention. Scoped per (user, client): a Pro may hold one
  // active ticket per client in a queue, plus one for themselves (client null).
  // Anonymous walk-ins have no account and are not rate-limited this way.
  if (userId) {
    const active = await tx`select count(*)::int as c from tickets
                 where queue_id = ${queueId} and user_id = ${userId}
                   and client_id is not distinct from ${clientId}
                   and status in ('waiting', 'called', 'in_progress')`;
    if ((active[0]?.c ?? 0) > 0) {
      return { ok: false, code: 'active_ticket', error: 'You already have an active ticket' };
    }
  }

  // Capacity is per service: one operator serves one slot for one slot
  // duration, so a service's capacity is the operators assigned to that leaf
  // assignment. Service-less queues fall back to the queue-wide count.
  if (slotStart) {
    const capacity = assignmentId
      ? Number((await tx`select get_assignment_operator_count(${assignmentId}) as n`)[0]?.n ?? 0)
      : Math.max(Number((await tx`select get_queue_operator_count(${queueId}) as n`)[0]?.n ?? 1), 1);
    if (capacity <= 0) {
      return { ok: false, code: 'unstaffed', error: 'This service has no operators assigned' };
    }
    const countRows = await tx`select count(*)::int as c from tickets
                                 where queue_id = ${queueId}
                                   and status in ('waiting', 'called', 'in_progress')
                                   and slot_start = ${slotStart.toISOString()}
                                   and assignment_id is not distinct from ${assignmentId}`;
    if ((countRows[0]?.c ?? 0) >= capacity) {
      return { ok: false, code: 'slot_full', error: 'This time slot is full' };
    }

    // A freed slot is first offered to subscribers (J3). While a pending offer
    // holds it, only that subscriber may take it; everyone else waits for the
    // cascade to finish and the slot to unlock. Reservation is per service.
    const reserved = await tx`
      select 1 from slot_offers
      where queue_id = ${queueId}
        and slot_start = ${slotStart.toISOString()}
        and status = 'pending'
        and user_id <> ${userId}
        and assignment_id is not distinct from ${assignmentId}
      limit 1`;
    if (reserved.length > 0) {
      return { ok: false, code: 'slot_reserved', error: 'This slot is reserved for another subscriber' };
    }
  }

  const nextRows = await tx`select get_next_ticket_number(${queueId}) as j`;
  const next = (nextRows[0]?.j ?? null) as { count: number; max_pos: number } | null;
  const seq = (next?.count ?? 0) + 1;
  const nextPos = (next?.max_pos ?? 0) + 1;
  const ticketNumber = `TKT-${String(seq).padStart(3, '0')}`;

  const inserted = await tx<TicketRow[]>`
    insert into tickets (
      queue_id, user_id, position, status, booking_time, ticket_number,
      confirmation_code, assignment_id, slot_start, slot_end, check_in_deadline,
      client_id
    ) values (
      ${queueId}, ${userId}, ${nextPos}, 'waiting', now(), ${ticketNumber},
      ${makeConfirmationCode()}, ${assignmentId},
      ${slotStart ? slotStart.toISOString() : null},
      ${slotEnd ? slotEnd.toISOString() : null},
      ${slotStart ? slotStart.toISOString() : null},
      ${clientId}
    )
    returning *`;
  const ticket = inserted[0];
  if (!ticket) {
    return { ok: false, code: 'failed', error: 'Ticket insert failed' };
  }
  return { ok: true, ticket };
}

/** Standalone booking (free queues): opens its own transaction. */
export async function bookTicket(input: BookTicketInput): Promise<BookTicketResult> {
  try {
    return await sql.begin((tx) => bookTicketTx(tx, input));
  } catch (e) {
    return { ok: false, code: 'failed', error: e instanceof Error ? e.message : String(e) };
  }
}
