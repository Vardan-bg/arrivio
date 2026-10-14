import { sql } from '../db';

/**
 * Anonymized schedule state for one service, up to a day's end (the live
 * delay forecast's data source).
 *
 * A booking customer may compute how far a slot is likely to slip without ever
 * seeing who else is booked: only the slot time, the open status, the service
 * order and the actual service start are exposed — never a user reference,
 * name or contact. `position` orders bookings that share a slot.
 *
 * `before` is the end of the client's selected day: every still-open booking
 * with a slot before it can delay that day (overdue ones included); terminal
 * bookings free capacity and are excluded.
 */

const ACTIVE = ['waiting', 'called', 'in_progress'] as const;
/** Defensive bound: a day's open bookings are far fewer; keeps the payload small. */
const MAX_BOOKINGS = 500;

export type DayScheduleBooking = {
  slotStart: string;
  status: (typeof ACTIVE)[number];
  position: number | null;
  serviceStartTime: string | null;
};

export async function getDaySchedule(
  queueId: string,
  assignmentId: string | null,
  before: string,
): Promise<DayScheduleBooking[]> {
  const rows = await sql<
    {
      slot_start: Date | string;
      status: (typeof ACTIVE)[number];
      position: number | null;
      service_start_time: Date | string | null;
    }[]
  >`
    select t.slot_start, t.status::text as status, t.position, t.service_start_time
    from tickets t
    where t.queue_id = ${queueId}
      and t.status::text in ${sql(ACTIVE)}
      and t.assignment_id is not distinct from ${assignmentId}
      and t.slot_start is not null
      and t.slot_start < ${before}
    order by t.slot_start asc, t.position asc nulls last
    limit ${MAX_BOOKINGS}`;
  return rows.map((r) => ({
    slotStart: new Date(r.slot_start).toISOString(),
    status: r.status,
    position: r.position,
    serviceStartTime: r.service_start_time ? new Date(r.service_start_time).toISOString() : null,
  }));
}
