import type { TransactionSql } from 'postgres';
import { sql } from '../db';

/** Caller holds shift:<operator> until the service write commits. */
export async function serviceShiftError(tx: TransactionSql, queueId: string, operatorId: string) {
  const [shift] = await tx`select s.id, exists(select 1 from operator_availability a
    where a.shift_id=s.id and a.ended_at is null) available
    from operator_shifts s join queues q on q.id=${queueId}
    where s.operator_id=${operatorId} and s.ended_at is null
      and (s.started_at at time zone coalesce(q.timezone,'UTC'))::date=(now() at time zone coalesce(q.timezone,'UTC'))::date
      and (s.org_id=q.organization_id or (q.organization_id is null and s.queue_id=q.id))`;
  return !shift ? 'shift_required' : !shift.available ? 'shift_paused' : null;
}

/** Commit-delivered invalidation through the existing queue signal transport. */
export async function notifyShiftChange(
  tx: TransactionSql,
  orgId: string | null,
  queueId: string | null,
) {
  await tx`select pg_notify('arrivio_ticket_change', json_build_object('queue_id',id,'event','shift')::text)
    from queues where organization_id=${orgId} or id=${queueId}`;
}

/** Bounded maintenance pass; also callable for one operator in isolated tests.
 * Uses the same operator lock as start/end/service, never interrupts service,
 * and rechecks the day under that lock. No per-user timers or background jobs.
 */
export async function closeStaleShifts(now = new Date(), operatorId?: string): Promise<number> {
  const at = now.toISOString();
  const stale = sql`(
    (q.id is not null and (s.started_at at time zone coalesce(q.timezone,'UTC'))::date < (${at}::timestamptz at time zone coalesce(q.timezone,'UTC'))::date)
    or (q.id is null and case when exists(select 1 from queues oq where oq.organization_id=s.org_id)
      then not exists(select 1 from queues oq where oq.organization_id=s.org_id
        and (s.started_at at time zone coalesce(oq.timezone,'UTC'))::date >= (${at}::timestamptz at time zone coalesce(oq.timezone,'UTC'))::date)
      else (s.started_at at time zone 'UTC')::date < (${at}::timestamptz at time zone 'UTC')::date end)
  )`;
  const idle = sql`not exists(select 1 from operations_service_sessions ss where ss.operator_id=s.operator_id and ss.ended_at is null)`;
  const candidates = await sql<
    { id: string; operator_id: string }[]
  >`select s.id,s.operator_id from operator_shifts s
    left join queues q on q.id=coalesce(s.work_queue_id,s.queue_id)
    where s.ended_at is null and ${stale} and ${idle}
      ${operatorId ? sql`and s.operator_id=${operatorId}` : sql``}
    order by s.started_at,s.id limit 100`;
  let closed = 0;
  for (const candidate of candidates) {
    const changed = await sql.begin(async (tx) => {
      const [lock] =
        await tx`select pg_try_advisory_xact_lock(hashtextextended(${`shift:${candidate.operator_id}`},0)) locked`;
      if (!lock.locked) return false;
      const [shift] = await tx`select s.id,s.org_id,s.queue_id from operator_shifts s
        left join queues q on q.id=coalesce(s.work_queue_id,s.queue_id)
        where s.id=${candidate.id} and s.ended_at is null and ${stale} and ${idle} for update of s`;
      if (!shift) return false;
      await tx`update operator_availability set ended_at=clock_timestamp() where shift_id=${shift.id} and ended_at is null`;
      await tx`update operator_shifts set ended_at=clock_timestamp() where id=${shift.id}`;
      await notifyShiftChange(tx, shift.org_id, shift.queue_id);
      return true;
    });
    if (changed) closed++;
  }
  return closed;
}
