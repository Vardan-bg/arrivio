import type { TransactionSql } from 'postgres';

import { sql } from '../db';

export type TicketRow = {
  id: string;
  queue_id: string;
  user_id: string;
  position: number | null;
  status: string;
  ticket_number: string | null;
  confirmation_code: string | null;
  assignment_id: string | null;
  slot_start: string | null;
  slot_end: string | null;
  check_in_deadline: string | null;
  booking_time: string;
  created_at: string;
  updated_at: string;
};

export type BookTicketInput = {
  queueId: string;
  userId: string;
  assignmentId?: string | null;
  slotStart?: Date | null;
  slotEnd?: Date | null;
};

export type BookTicketResult =
  | { ok: true; ticket: TicketRow }
  | {
      ok: false;
      code: 'past_slot' | 'active_ticket' | 'slot_full' | 'slot_reserved' | 'failed';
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
  const { queueId, userId, assignmentId = null, slotStart = null, slotEnd = null } = input;

  if (slotStart && slotStart <= new Date()) {
    return { ok: false, code: 'past_slot', error: 'Cannot book a slot in the past' };
  }

  // Serialize bookings for this queue within the transaction.
  await tx`select pg_advisory_xact_lock(hashtextextended(${queueId}, 0))`;

  // Double-booking prevention.
  const active = await tx`select count(*)::int as c from tickets
               where queue_id = ${queueId} and user_id = ${userId}
                 and status in ('waiting', 'called', 'in_progress')`;
  if ((active[0]?.c ?? 0) > 0) {
    return { ok: false, code: 'active_ticket', error: 'You already have an active ticket' };
  }

  // Operator-availability capacity check for the slot.
  if (slotStart) {
    const crewRows = await tx`select get_queue_operator_count(${queueId}) as n`;
    const maxCrew = Math.max(Number(crewRows[0]?.n ?? 1), 1);
    const countRows = await tx`select count(*)::int as c from tickets
                                 where queue_id = ${queueId}
                                   and status in ('waiting', 'called', 'in_progress')
                                   and slot_start = ${slotStart.toISOString()}`;
    if ((countRows[0]?.c ?? 0) >= maxCrew) {
      return { ok: false, code: 'slot_full', error: 'This time slot is full' };
    }

    // A freed slot is first offered to subscribers (J3). While a pending offer
    // holds it, only that subscriber may take it; everyone else waits for the
    // cascade to finish and the slot to unlock.
    const reserved = await tx`
      select 1 from slot_offers
      where queue_id = ${queueId}
        and slot_start = ${slotStart.toISOString()}
        and status = 'pending'
        and user_id <> ${userId}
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
      confirmation_code, assignment_id, slot_start, slot_end, check_in_deadline
    ) values (
      ${queueId}, ${userId}, ${nextPos}, 'waiting', now(), ${ticketNumber},
      ${makeConfirmationCode()}, ${assignmentId},
      ${slotStart ? slotStart.toISOString() : null},
      ${slotEnd ? slotEnd.toISOString() : null},
      ${slotStart ? slotStart.toISOString() : null}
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
