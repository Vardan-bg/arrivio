import type { TransactionSql } from 'postgres';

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
