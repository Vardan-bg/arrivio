import type { TransactionSql } from 'postgres';

import { sql } from '../db';
import { serviceShiftError } from './shifts';

import { bookTicketTx, type TicketRow } from './booking';
import { drainReleasesTx, type Notify } from './freedSlots';
import { notifyTicketCancelled } from './event-notify';
import { dispatchNotification } from './notify';

export type StaffRole = 'owner' | 'operator' | 'monitor' | null;

/**
 * Server-side equivalent of the RLS helper is_queue_staff(): queue owner or
 * active queue operator. The backend bypasses RLS, so every staff-gated
 * route must run this check explicitly.
 */
export async function getStaffRole(queueId: string, userId: string): Promise<StaffRole> {
  const rows = await sql<{ role: 'owner' | 'operator' | 'monitor' }[]>`
    select case
             when q.owner_id = ${userId} then 'owner'
             when qo.operator_id is not null then 'operator'
             else 'monitor'
           end as role
    from queues q
    left join queue_operators qo
      on qo.queue_id = q.id and qo.operator_id = ${userId} and qo.status = 'active'
    where q.id = ${queueId}
      and (
        q.owner_id = ${userId}
        or qo.operator_id is not null
        or exists (
          select 1
          from queue_monitors qm
          join profiles monitor_profile on monitor_profile.email = qm.email
          where qm.queue_id = q.id and monitor_profile.id = ${userId}
        )
      )`;
  return rows[0]?.role ?? null;
}

async function recomputePositions(queueId: string, tx: TransactionSql): Promise<void> {
  await tx`
    update tickets t
    set position = s.rn
    from (
      select id, row_number() over (order by position asc) as rn
      from tickets
      where queue_id = ${queueId} and status in ('waiting', 'called', 'in_progress')
    ) s
    where t.id = s.id and t.position is distinct from s.rn`;
}

function makeConfirmationCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export type CancelResult =
  { ok: true } | { ok: false; code: 'not_found' | 'forbidden' | 'invalid_state'; error: string };

/** Cancel a ticket. Allowed for the ticket owner or queue staff. */
export async function cancelTicket(ticketId: string, userId: string): Promise<CancelResult> {
  const rows = await sql<
    { id: string; queue_id: string; user_id: string | null; status: string }[]
  >`
    select id, queue_id, user_id, status from tickets where id = ${ticketId}`;
  const ticket = rows[0];
  if (!ticket) {
    return { ok: false, code: 'not_found', error: 'Ticket not found' };
  }
  if (ticket.user_id !== userId && !(await getStaffRole(ticket.queue_id, userId))) {
    return { ok: false, code: 'forbidden', error: 'Not allowed to cancel this ticket' };
  }
  if (ticket.status === 'cancelled') {
    return { ok: true };
  }
  if (ticket.status === 'completed' || ticket.status === 'no_show') {
    return { ok: false, code: 'invalid_state', error: `Ticket is already ${ticket.status}` };
  }
  // Same transaction: cancel + renumber + hand the freed slot to the FIFO
  // watcher (or leave it open) — the slot is never observably open.
  const notifies = await sql.begin(async (tx) => {
    // Advisory lock first (bookings/claims take it first too) — consistent order.
    await tx`select pg_advisory_xact_lock(hashtextextended(${ticket.queue_id}, 0))`;
    await tx`select set_config('arrivio.actor_id', ${userId}, true)`;
    await tx`select set_config('arrivio.reason', 'cancelled_by_user', true)`;
    await tx`update tickets set status = 'cancelled' where id = ${ticketId}`;
    await recomputePositions(ticket.queue_id, tx);
    return drainReleasesTx(tx, ticket.queue_id, new Date());
  });
  for (const n of notifies) await dispatchNotification(n);
  // A staff cancel of someone else's booking is invisible to the customer
  // until they open the app — tell them (push or email) right away.
  if (ticket.user_id && ticket.user_id !== userId) {
    await notifyTicketCancelled(ticketId);
  }
  return { ok: true };
}

const ACTIONABLE_STATUSES = ['called', 'in_progress', 'completed', 'cancelled', 'no_show'] as const;
export type ActionableStatus = (typeof ACTIONABLE_STATUSES)[number];

export type StatusResult =
  | { ok: true; ticket: TicketRow }
  | {
      ok: false;
      code:
        | 'not_found'
        | 'forbidden'
        | 'invalid_status'
        | 'operator_busy'
        | 'ineligible_operator'
        | 'shift_required'
        | 'shift_paused';
      error: string;
    };

/** Staff status transition (call / start / complete / cancel / no-show). */
export async function updateTicketStatus(
  ticketId: string,
  status: ActionableStatus,
  userId: string,
): Promise<StatusResult> {
  if (!ACTIONABLE_STATUSES.includes(status)) {
    return { ok: false, code: 'invalid_status', error: 'Invalid status' };
  }
  const rows = await sql<{ id: string; queue_id: string }[]>`
    select id, queue_id from tickets where id = ${ticketId}`;
  const ticket = rows[0];
  if (!ticket) {
    return { ok: false, code: 'not_found', error: 'Ticket not found' };
  }
  const staffRole = await getStaffRole(ticket.queue_id, userId);
  if (!staffRole || (staffRole === 'monitor' && status === 'in_progress')) {
    return { ok: false, code: 'forbidden', error: 'Only queue staff can update ticket status' };
  }

  const released = status === 'cancelled' || status === 'no_show' || status === 'completed';
  const outcome = await sql.begin<{
    result: TicketRow | null;
    notifies: Notify[];
    busy?: boolean;
    ineligible?: boolean;
    shiftError?: 'shift_required' | 'shift_paused';
  }>(async (tx) => {
    // Advisory lock first (bookings/claims take it first too) — consistent order.
    await tx`select pg_advisory_xact_lock(hashtextextended(${ticket.queue_id}, 0))`;
    await tx`select pg_advisory_xact_lock(hashtextextended(${`shift:${userId}`}, 0))`;
    await tx`select set_config('arrivio.actor_id', ${staffRole === 'monitor' ? '' : userId}, true)`;
    const [current] = await tx<TicketRow[]>`select * from tickets where id=${ticketId} for update`;
    if (current?.status === status) return { result: current, notifies: [] };
    // Removing future eligibility must not strand an existing service: terminal
    // actions remain available. New calls/starts require CURRENT eligibility.
    if (
      staffRole === 'operator' &&
      current?.assignment_id &&
      (status === 'called' || status === 'in_progress')
    ) {
      const [link] =
        await tx`select 1 from operator_assignments where operator_id=${userId} and assignment_id=${current.assignment_id}`;
      if (!link) return { result: null, notifies: [], ineligible: true };
    }
    if (status === 'in_progress' || (status === 'called' && staffRole !== 'monitor')) {
      const shiftError = await serviceShiftError(tx, ticket.queue_id, userId);
      if (shiftError) return { result: null, notifies: [], shiftError };
    }
    if (status === 'in_progress') {
      const [open] =
        await tx`select ticket_id from operations_service_sessions where operator_id=${userId} and ended_at is null`;
      if (open && open.ticket_id !== ticketId) return { result: null, notifies: [], busy: true };
    }
    const updated = await tx<TicketRow[]>`
        update tickets set
          status = ${status},
          service_start_time = case when ${status} = 'in_progress' then clock_timestamp() else service_start_time end,
          completion_time = case when ${status} = 'completed' then clock_timestamp() else completion_time end,
          checked_in_at = case when ${status} = 'called' then clock_timestamp() else checked_in_at end
        where id = ${ticketId}
        returning *`;
    const result = updated[0];
    if (!result) return { result: null, notifies: [] as Notify[] };
    if (released) {
      // Leaving the active set frees the slot → offer it in this same commit.
      await recomputePositions(result.queue_id, tx);
      return { result, notifies: await drainReleasesTx(tx, result.queue_id, new Date()) };
    }
    return { result, notifies: [] as Notify[] };
  });
  if (outcome.shiftError) return { ok: false, code: outcome.shiftError, error: outcome.shiftError };
  if (outcome.ineligible)
    return { ok: false, code: 'ineligible_operator', error: 'ineligible_operator' };
  if (outcome.busy)
    return { ok: false, code: 'operator_busy', error: 'Operator is already serving a ticket' };
  if (!outcome.result) {
    return { ok: false, code: 'not_found', error: 'Ticket not found' };
  }
  for (const n of outcome.notifies) await dispatchNotification(n);
  // Status route is staff-only, so a 'cancelled' here is the organizer acting
  // on the customer's booking — unless staff cancelled their own ticket.
  if (status === 'cancelled' && outcome.result.user_id && outcome.result.user_id !== userId) {
    await notifyTicketCancelled(ticketId);
  }
  return { ok: true, ticket: outcome.result };
}

export type RedirectResult =
  | { ok: true; ticket: TicketRow }
  | {
      ok: false;
      code: 'not_found' | 'forbidden' | 'invalid_state' | 'invalid_assignment';
      error: string;
    };

/**
 * Move an active ticket to another service of the same queue (or to one of
 * the queue's organization-wide services). Staff-only.
 *
 * This is the operator console's "redirect to another operator" action, moved
 * off the client's direct PostgREST update when ticket writes became
 * backend-only. Mirrors cancelTicket's shape: the per-queue advisory lock
 * keeps it consistent with bookings/claims, and the change frees the old
 * service's slot through the release outbox in the same commit (the
 * `tickets_release_slot` trigger enqueues it; drainReleasesTx hands it to the
 * next watcher before it can be observed open).
 */
export async function redirectTicket(
  ticketId: string,
  assignmentId: string,
  userId: string,
): Promise<RedirectResult> {
  const rows = await sql<{ id: string; queue_id: string; status: string }[]>`
    select id, queue_id, status from tickets where id = ${ticketId}`;
  const ticket = rows[0];
  if (!ticket) return { ok: false, code: 'not_found', error: 'Ticket not found' };
  if (!(await getStaffRole(ticket.queue_id, userId))) {
    return { ok: false, code: 'forbidden', error: 'Only queue staff can redirect a ticket' };
  }
  // A terminal ticket has no schedule or capacity to move.
  if (!['waiting', 'called', 'in_progress'].includes(ticket.status)) {
    return { ok: false, code: 'invalid_state', error: `Ticket is ${ticket.status}` };
  }
  const target = await sql<{ id: string }[]>`
    select a.id
    from queue_assignments a
    join queues q on q.id = ${ticket.queue_id}
    where a.id = ${assignmentId}
      and (
        a.queue_id = ${ticket.queue_id}
        or (a.scope = 'org' and a.organization_id = q.organization_id)
      )`;
  if (!target[0]) {
    return { ok: false, code: 'invalid_assignment', error: 'Unknown service for this queue' };
  }

  const outcome = await sql.begin<{ result: TicketRow | null; notifies: Notify[] }>(async (tx) => {
    // Advisory lock first (bookings/claims take it first too) — consistent order.
    await tx`select pg_advisory_xact_lock(hashtextextended(${ticket.queue_id}, 0))`;
    // Redirect preserves the recorded participants rather than claiming the redirecting staff served it.
    await tx`select set_config('arrivio.actor_id', '', true)`;
    const updated = await tx<TicketRow[]>`
        update tickets set assignment_id = ${assignmentId}
        where id = ${ticketId}
        returning *`;
    const result = updated[0];
    if (!result) return { result: null, notifies: [] as Notify[] };
    return { result, notifies: await drainReleasesTx(tx, ticket.queue_id, new Date()) };
  });
  if (!outcome.result) {
    return { ok: false, code: 'not_found', error: 'Ticket not found' };
  }
  for (const n of outcome.notifies) await dispatchNotification(n);
  return { ok: true, ticket: outcome.result };
}

export type VerifyResult =
  | { ok: true; ticket: TicketRow }
  | { ok: false; code: 'forbidden' | 'invalid' | 'expired'; error: string };

/**
 * Verify a confirmation code for a queue and check the ticket in. Staff-only.
 * Lookup by (queue_id, code) happens server-side so the code is never
 * cross-checked against client-supplied ticket ids.
 */
export async function verifyTicket(
  queueId: string,
  code: string,
  userId: string,
): Promise<VerifyResult> {
  if (!(await getStaffRole(queueId, userId))) {
    return { ok: false, code: 'forbidden', error: 'Only queue staff can verify tickets' };
  }
  const rows = await sql<TicketRow[]>`
    select * from tickets
    where queue_id = ${queueId}
      and confirmation_code = ${code}
      and status in ('waiting', 'called', 'in_progress')`;
  const ticket = rows[0];
  if (!ticket) {
    return { ok: false, code: 'invalid', error: 'Ticket not found or code mismatch' };
  }
  if (ticket.check_in_deadline && new Date(ticket.check_in_deadline) < new Date()) {
    const notifies = await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${queueId}, 0))`;
      await tx`select set_config('arrivio.actor_id', ${userId}, true)`;
      await tx`select set_config('arrivio.reason', 'expired', true)`;
      await tx`update tickets set status = 'cancelled' where id = ${ticket.id}`;
      await recomputePositions(queueId, tx);
      return drainReleasesTx(tx, queueId, new Date());
    });
    for (const n of notifies) await dispatchNotification(n);
    return { ok: false, code: 'expired', error: 'Ticket expired' };
  }
  const now = new Date();
  const checkedInAt =
    ticket.slot_start && now < new Date(ticket.slot_start)
      ? (ticket.check_in_deadline ?? ticket.slot_start)
      : now.toISOString();
  const updated = await sql<TicketRow[]>`
    update tickets set checked_in_at = ${checkedInAt}
    where id = ${ticket.id}
    returning *`;
  return { ok: true, ticket: updated[0] ?? ticket };
}

export type WalkinResult =
  | { ok: true; ticket: TicketRow; duplicate?: boolean }
  | {
      ok: false;
      code:
        | 'forbidden'
        | 'not_found'
        | 'past_slot'
        | 'active_ticket'
        | 'slot_full'
        | 'slot_reserved'
        | 'unstaffed'
        | 'wrong_mode'
        | 'failed';
      error: string;
    };

/**
 * Register a walk-in: staff checks the customer in immediately, assigning
 * the first slot today with spare operator capacity (port of the client
 * registerWalkin). Serialized per queue with an advisory lock, same as
 * bookTicketTx, so the slot-capacity scan cannot race.
 *
 * `userId` is the customer's account when one is known. A walk-in at the
 * door usually has none: the ticket is anonymous (null user) so staff can
 * issue one ticket per visitor instead of colliding on their own account.
 */
export async function registerWalkin(
  queueId: string,
  userId: string | null,
  assignmentId: string | null,
  staffUserId: string,
  deviceOperation?: { sessionId: string; key: string },
): Promise<WalkinResult> {
  if (!(await getStaffRole(queueId, staffUserId))) {
    return { ok: false, code: 'forbidden', error: 'Only queue staff can register walk-ins' };
  }

  try {
    return await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${queueId}, 0))`;

      if (deviceOperation) {
        const [session] =
          await tx`select id from queue_device_sessions where id=${deviceOperation.sessionId}
          and queue_id=${queueId} and approved_by=${staffUserId} and revoked_at is null and (expires_at is null or expires_at>now()) for update`;
        if (!session) return { ok: false, code: 'forbidden', error: 'Device access ended' };
        const [prior] = await tx`select service_id, ticket_id from queue_device_operations
          where session_id=${deviceOperation.sessionId} and operation_key=${deviceOperation.key}`;
        if (prior) {
          if (prior.service_id !== assignmentId)
            return {
              ok: false,
              code: 'forbidden',
              error: 'Operation already used for another service',
            };
          const [ticket] = await tx<TicketRow[]>`select * from tickets where id=${prior.ticket_id}`;
          if (ticket) return { ok: true, ticket, duplicate: true };
        }
      }

      const checkedInAt = new Date();
      let slotStart: string | null = null;

      const queueRows = await tx<
        {
          slot_duration: number | null;
          working_hours: Record<string, { start?: string; end?: string }> | null;
        }[]
      >`
        select slot_duration, working_hours from queues where id = ${queueId}`;
      const queue = queueRows[0];
      if (!queue) {
        return { ok: false, code: 'not_found', error: 'Queue not found' };
      }

      if (queue.slot_duration && queue.working_hours) {
        const todayKey = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][checkedInAt.getDay()];
        const hours = queue.working_hours[todayKey];

        if (hours?.start && hours?.end) {
          const [sh, sm] = hours.start.split(':').map(Number);
          const [eh, em] = hours.end.split(':').map(Number);
          const dayStart = new Date(
            checkedInAt.getFullYear(),
            checkedInAt.getMonth(),
            checkedInAt.getDate(),
          );
          dayStart.setHours(sh, sm, 0, 0);
          const dayEnd = new Date(
            checkedInAt.getFullYear(),
            checkedInAt.getMonth(),
            checkedInAt.getDate(),
          );
          dayEnd.setHours(eh, em, 0, 0);

          const slots: Date[] = [];
          const cur = new Date(dayStart);
          while (cur < dayEnd) {
            if (cur > checkedInAt) slots.push(new Date(cur));
            cur.setMinutes(cur.getMinutes() + queue.slot_duration);
          }

          if (slots.length > 0) {
            const countRows = await tx<{ slot_start: string; c: number }[]>`
              select slot_start, count(*)::int as c from tickets
              where queue_id = ${queueId}
                and status in ('waiting', 'called', 'in_progress')
                and slot_start >= ${dayStart.toISOString()}
                and slot_start < ${dayEnd.toISOString()}
              group by slot_start`;
            const counts: Record<string, number> = {};
            for (const r of countRows) {
              counts[new Date(r.slot_start).toISOString()] = r.c;
            }
            const crewRows = await tx`select get_queue_operator_count(${queueId}) as n`;
            const maxCrew = Math.max(Number(crewRows[0]?.n ?? 1), 1);

            slotStart = slots[0].toISOString();
            for (const slot of slots) {
              const s = slot.toISOString();
              if ((counts[s] ?? 0) < maxCrew) {
                slotStart = s;
                break;
              }
            }
          }
        }
      }

      const booked = await bookTicketTx(tx, {
        queueId,
        userId,
        assignmentId,
        slotStart: slotStart ? new Date(slotStart) : null,
        slotEnd: null,
      });
      if (!booked.ok) {
        return { ok: false, code: booked.code, error: booked.error };
      }

      const updated = await tx<TicketRow[]>`
        update tickets set checked_in_at = ${checkedInAt.toISOString()}
        where id = ${booked.ticket.id}
        returning *`;
      if (deviceOperation)
        await tx`insert into queue_device_operations(session_id,operation_key,service_id,ticket_id)
        values (${deviceOperation.sessionId},${deviceOperation.key},${assignmentId},${booked.ticket.id})`;
      return { ok: true, ticket: updated[0] ?? booked.ticket };
    });
  } catch (e) {
    return { ok: false, code: 'failed', error: e instanceof Error ? e.message : String(e) };
  }
}

export type ExtendResult =
  { ok: true; ticket: TicketRow } | { ok: false; code: 'not_found' | 'forbidden'; error: string };

/**
 * Extend a ticket's check-in deadline. Allowed for the ticket owner or queue
 * staff. Afterwards the active list is re-ordered by check-in deadline
 * (nulls first), then position — same as the client version.
 */
export async function extendCheckInDeadline(
  ticketId: string,
  minutes: number,
  userId: string,
): Promise<ExtendResult> {
  const rows = await sql<
    {
      id: string;
      queue_id: string;
      user_id: string | null;
      check_in_deadline: string | null;
    }[]
  >`
    select id, queue_id, user_id, check_in_deadline from tickets where id = ${ticketId}`;
  const ticket = rows[0];
  if (!ticket) {
    return { ok: false, code: 'not_found', error: 'Ticket not found' };
  }
  if (ticket.user_id !== userId && !(await getStaffRole(ticket.queue_id, userId))) {
    return { ok: false, code: 'forbidden', error: 'Not allowed to extend this ticket' };
  }

  const current = ticket.check_in_deadline ? new Date(ticket.check_in_deadline) : new Date();
  const updated = new Date(current.getTime() + minutes * 60000);

  const result = await sql<TicketRow[]>`
    update tickets set check_in_deadline = ${updated.toISOString()}
    where id = ${ticketId}
    returning *`;
  const out = result[0];
  if (!out) {
    return { ok: false, code: 'not_found', error: 'Ticket not found' };
  }

  await sql`
    update tickets t
    set position = s.rn
    from (
      select id, row_number() over (
        order by check_in_deadline asc nulls first, position asc
      ) as rn
      from tickets
      where queue_id = ${ticket.queue_id} and status in ('waiting', 'called', 'in_progress')
    ) s
    where t.id = s.id and t.position is distinct from s.rn`;

  return { ok: true, ticket: out };
}
