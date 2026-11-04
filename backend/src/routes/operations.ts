import type { FastifyInstance } from 'fastify';
import { sql } from '../db';
import { operationsApplyRoutes } from '../lib/operations-apply';
import { getOrgRole } from '../lib/orgs';
import { hasFeature } from '../lib/entitlements';
import { serviceShiftError, notifyShiftChange } from '../lib/shifts';
import { getStaffRole } from '../lib/tickets';
import { queueHistoryCoverage, type OperationsTimeline } from '../lib/operations';
import {
  nextDate,
  queueOpeningTime,
  validOperationsDate,
  type WorkingHours,
} from '../lib/operations-time';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ROWS = 20000;

export async function operationsRoutes(app: FastifyInstance) {
  await operationsApplyRoutes(app);
  // Presence is not an entitlement: all legitimate operators can record their work.
  for (const scope of ['orgs', 'queues'] as const) {
    app.get<{ Params: { orgId: string } }>(
      `/api/${scope}/:orgId/operations/shift`,
      { preHandler: app.requireAuth },
      async (req, reply) => {
        if (!uuid.test(req.params.orgId)) return reply.code(400).send({ error: 'invalid_org' });
        const [queue] =
          scope === 'queues'
            ? await sql`select organization_id,timezone from queues where id=${req.params.orgId}`
            : [];
        const orgId = scope === 'orgs' ? req.params.orgId : (queue?.organization_id ?? null);
        const timezone = queue?.timezone ?? 'UTC';
        if (
          !(scope === 'orgs'
            ? await getOrgRole(req.params.orgId, req.userId)
            : await getStaffRole(req.params.orgId, req.userId))
        )
          return reply.code(403).send({ error: 'forbidden' });
        const [shift] =
          await sql`select s.*, exists(select 1 from operator_availability a where a.shift_id=s.id and a.ended_at is null) available,
          exists(select 1 from operations_service_sessions ss where ss.operator_id=s.operator_id and ss.ended_at is null) serving
        from operator_shifts s where (org_id=${orgId} or (org_id is null and queue_id=${req.params.orgId})) and operator_id=${req.userId} and ended_at is null
          and (s.started_at at time zone ${timezone})::date=(now() at time zone ${timezone})::date`;
        const [other] = shift
          ? []
          : await sql`select s.id,s.org_id,s.queue_id,(s.started_at at time zone ${timezone})::date < (now() at time zone ${timezone})::date stale,
          exists(select 1 from operations_service_sessions ss where ss.operator_id=s.operator_id and ss.ended_at is null) serving
          from operator_shifts s where operator_id=${req.userId} and ended_at is null limit 1`;
        return {
          shift: shift ?? null,
          otherShift: other
            ? {
                id: other.id,
                scope: other.org_id ? 'orgs' : 'queues',
                scopeId: other.org_id ?? other.queue_id,
                serving: other.serving,
                stale: other.stale,
              }
            : null,
        };
      },
    );
    app.post<{
      Params: { orgId: string };
      Body: { action?: 'start' | 'end' | 'pause' | 'resume' };
    }>(
      `/api/${scope}/:orgId/operations/shift`,
      { preHandler: app.requireAuth },
      async (req, reply) => {
        const scopeId = req.params.orgId,
          action = req.body?.action;
        if (!uuid.test(scopeId) || !action || !['start', 'end', 'pause', 'resume'].includes(action))
          return reply.code(400).send({ error: 'invalid_action' });
        // End/pause remain possible after membership removal; never strand an open shift.
        const [queue] =
          scope === 'queues'
            ? await sql`select organization_id,timezone from queues where id=${scopeId}`
            : [];
        const orgId = scope === 'orgs' ? scopeId : (queue?.organization_id ?? null);
        const timezone = queue?.timezone ?? 'UTC';
        const queueId = orgId ? null : scopeId;
        const role =
          scope === 'orgs'
            ? await getOrgRole(scopeId, req.userId)
            : await getStaffRole(scopeId, req.userId);
        // Authorize before taking the advisory lock: an unauthorized caller
        // must not burn a queue lock and a transaction before the 403.
        if ((action === 'start' || action === 'resume') && (!role || role === 'monitor'))
          return reply.code(403).send({ error: 'forbidden' });
        const result = await sql.begin(async (tx) => {
          await tx`select pg_advisory_xact_lock(hashtextextended(${`shift:${req.userId}`},0))`;
          const [activeShift] =
            await tx`select *, (started_at at time zone ${timezone})::date < (now() at time zone ${timezone})::date stale from operator_shifts where operator_id=${req.userId} and ended_at is null for update`;
          let shift: typeof activeShift | undefined = activeShift;
          if (action === 'start' && shift?.stale) {
            const [serving] =
              await tx`select 1 from operations_service_sessions where operator_id=${req.userId} and ended_at is null`;
            if (serving) return { error: 'operator_serving' };
            await tx`update operator_availability set ended_at=clock_timestamp() where shift_id=${shift.id} and ended_at is null`;
            await tx`update operator_shifts set ended_at=clock_timestamp() where id=${shift.id}`;
            await notifyShiftChange(tx, shift.org_id, shift.queue_id);
            shift = undefined;
          }
          if (shift && (shift.org_id !== orgId || shift.queue_id !== queueId))
            return { error: 'shift_other_organization' };
          if (!shift && action !== 'start') return { error: 'shift_not_started' };
          if (action === 'start') {
            if (shift) return { error: 'shift_already_started' };
            const [created] =
              await tx`insert into operator_shifts(org_id,queue_id,operator_id,work_queue_id) values(${orgId},${queueId},${req.userId},${scope === 'queues' ? scopeId : null}) returning *`;
            await tx`insert into operator_availability(shift_id,started_at) values(${created.id},${created.started_at})`;
            await notifyShiftChange(tx, orgId, queueId);
            return { shift: created };
          }
          const [busy] =
            await tx`select 1 from operations_service_sessions where operator_id=${req.userId} and ended_at is null`;
          if (busy && action !== 'resume') return { error: 'operator_serving' };
          if (action === 'end' || action === 'pause') {
            await tx`update operator_availability set ended_at=clock_timestamp() where shift_id=${shift!.id} and ended_at is null`;
            if (action === 'end')
              await tx`update operator_shifts set ended_at=clock_timestamp() where id=${shift!.id}`;
          } else {
            await tx`insert into operator_availability(shift_id) values(${shift!.id}) on conflict do nothing`;
          }
          await notifyShiftChange(tx, orgId, queueId);
          return { ok: true };
        });
        if ('error' in result)
          return reply.code(result.error === 'forbidden' ? 403 : 409).send(result);
        return result;
      },
    );
  }

  // An additional participant must explicitly join. Eligibility never implies service.
  app.post<{ Params: { id: string } }>(
    '/api/tickets/:id/service/join',
    { preHandler: app.requireAuth },
    async (req, reply) => {
      if (!uuid.test(req.params.id)) return reply.code(400).send({ error: 'invalid_ticket' });
      const [ticket] =
        await sql`select t.queue_id,t.assignment_id,q.organization_id from tickets t join queues q on q.id=t.queue_id where t.id=${req.params.id}`;
      if (!ticket) return reply.code(404).send({ error: 'not_found' });
      const role = await getStaffRole(ticket.queue_id, req.userId);
      if (!role || role === 'monitor') return reply.code(403).send({ error: 'forbidden' });
      const result = await sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtextextended(${ticket.queue_id},0))`;
        await tx`select pg_advisory_xact_lock(hashtextextended(${`shift:${req.userId}`},0))`;
        const [current] =
          await tx`select status,assignment_id from tickets where id=${req.params.id} for update`;
        if (current?.status !== 'in_progress') return { error: 'not_serving' };
        if (
          role !== 'owner' &&
          !(
            await tx`select 1 from operator_assignments where operator_id=${req.userId} and assignment_id=${current.assignment_id}`
          )[0]
        )
          return { error: 'ineligible_operator' };
        const [open] =
          await tx`select ticket_id from operations_service_sessions where operator_id=${req.userId} and ended_at is null`;
        if (open)
          return open.ticket_id === req.params.id ? { ok: true } : { error: 'operator_busy' };
        const shiftError = await serviceShiftError(tx, ticket.queue_id, req.userId);
        if (shiftError) return { error: shiftError };
        await tx`insert into operations_service_sessions(org_id,queue_id,ticket_id,assignment_id,operator_id)
        values(${ticket.organization_id},${ticket.queue_id},${req.params.id},${current.assignment_id},${req.userId})`;
        return { ok: true };
      });
      if ('error' in result) return reply.code(409).send(result);
      return result;
    },
  );

  app.get<{
    Params: { orgId: string };
    Querystring: { queueId?: string; date?: string; locale?: string };
  }>(
    '/api/orgs/:orgId/operations/timeline',
    { preHandler: app.requireAuth },
    async (req, reply) => {
      const orgId = req.params.orgId;
      if (req.query.date !== undefined && !validOperationsDate(req.query.date))
        return reply.code(400).send({ error: 'invalid_date' });
      if (!uuid.test(orgId) || (req.query.queueId && !uuid.test(req.query.queueId)))
        return reply.code(400).send({ error: 'invalid_scope' });
      if ((await getOrgRole(orgId, req.userId)) !== 'owner')
        return reply.code(403).send({ error: 'forbidden' });
      if (!(await hasFeature(req.userId, 'owner', 'operations_overview')))
        return reply.code(402).send({ error: 'premium_required' });
      if (req.query.queueId) {
        const [target] =
          await sql`select mode from queues where id=${req.query.queueId} and organization_id=${orgId}`;
        if (!target) return reply.code(404).send({ error: 'not_found' });
        // Attendance is roster-only (RSVP + QR check-in, no ticket flow): it has
        // no Operations Room. The client hides the entry; keep the API honest
        // for hand-made URLs and stale bookmarks.
        if (target.mode === 'attendance')
          return reply.code(400).send({ error: 'queue_not_supported' });
      }
      const result = await sql.begin('isolation level repeatable read read only', async (tx) => {
        // Ordered and capped like every other row set below, so the org-wide
        // zone lookup cannot become an unbounded jsonb scan and the "first
        // zone" fallback stays deterministic across identical requests.
        const zones =
          await tx`select id,timezone,working_hours from queues where organization_id=${orgId} order by id limit ${MAX_ROWS + 1}`;
        const selected = req.query.queueId ? zones.find((q) => q.id === req.query.queueId) : null;
        if (req.query.queueId && !selected) return { error: 'not_found' };
        if (!selected && new Set(zones.map((q) => q.timezone)).size > 1)
          return { error: 'queue_selection_required' };
        const timezone = selected?.timezone ?? zones[0]?.timezone;
        if (!timezone || !(await tx`select 1 from pg_timezone_names where name=${timezone}`)[0])
          return { error: 'queue_timezone_required' };
        // Local-midnight convention: each bound is converted independently for DST.
        // server_now is reporting metadata, so it takes the fresh wall clock;
        // today/now stay pinned to the transaction snapshot (repeatable read)
        // so the day bounds and the event rows can never disagree.
        const [clock] =
          await tx`select to_char(current_timestamp at time zone ${timezone},'YYYY-MM-DD') today, clock_timestamp() server_now, ((current_timestamp at time zone ${timezone})::date+1)::timestamp at time zone ${timezone} tomorrow`;
        const schedule = selected ?? zones[0];
        const opening = queueOpeningTime(
          { timezone, working_hours: schedule?.working_hours as WorkingHours },
          new Date(clock.server_now).getTime(),
        );
        const notStarted =
          opening === null ||
          (opening !== undefined && opening > new Date(clock.server_now).getTime());
        const latestDate = notStarted ? nextDate(clock.today, -1) : clock.today;
        const date = req.query.date ?? latestDate;
        if (date > clock.today) return { error: 'future_date' };
        if (date > latestDate) return { error: 'day_not_started' };
        const [day] =
          await tx`select (${date}::date::timestamp at time zone ${timezone}) "dayStart",
          ((${date}::date+1)::timestamp at time zone ${timezone}) "dayEnd",
          least(current_timestamp,((${date}::date+1)::timestamp at time zone ${timezone})-interval '1 millisecond') "now"`;
        const config =
          await tx`select entity_id,kind,effective_from,effective_to,data from operations_config
          where org_id=${orgId} and effective_from<${day.dayEnd} and (effective_to is null or effective_to>=${day.dayStart})
          order by effective_from,id limit ${MAX_ROWS + 1}`;
        const eligibility =
          await tx`select operator_id,assignment_id,effective_from,effective_to from operations_eligibility
          where org_id=${orgId} and effective_from<${day.dayEnd} and (effective_to is null or effective_to>=${day.dayStart}) limit ${MAX_ROWS + 1}`;
        const shifts = await tx`select id,operator_id,started_at,ended_at from operator_shifts
          where org_id=${orgId} and started_at<${day.dayEnd} and (ended_at is null or ended_at>=${day.dayStart}) limit ${MAX_ROWS + 1}`;
        const availability =
          await tx`select a.shift_id,a.started_at,a.ended_at from operator_availability a join operator_shifts s on s.id=a.shift_id
          where s.org_id=${orgId} and a.started_at<${day.dayEnd} and (a.ended_at is null or a.ended_at>=${day.dayStart}) limit ${MAX_ROWS + 1}`;
        const events =
          await tx`select id::float8 id,ticket_id,queue_id,at,status,assignment_id,ticket_number,slot_start,slot_end,ticket_created_at,
          service_start,completion_time,
          case when actor_id in (select operator_id from operator_shifts where org_id=${orgId}
            union select operator_id from operations_eligibility where org_id=${orgId}
            union select owner_id from organizations where id=${orgId}) then actor_id else null end actor_id,
          case when actor_id is null then 'unknown' when actor_id in (select operator_id from operations_eligibility where org_id=${orgId}
            union select owner_id from organizations where id=${orgId}) then 'staff' else 'customer' end actor_kind,
          reason,baseline from (
            select * from operations_ticket_events where org_id=${orgId} and at>=${day.dayStart} and at<${day.dayEnd}
            union all
            select * from operations_ticket_events where org_id=${orgId} and at<${day.dayStart}
            and (effective_to is null or effective_to>=${day.dayStart}) and status in ('waiting','called','in_progress')
            -- Read-time closure leaves real rows intact. Do not reload years of
            -- stale unserved tickets: include recent prior-day evidence, today's
            -- appointments booked earlier, unknown anchors, and unresolved service.
            and (status='in_progress' or coalesce(slot_start,ticket_created_at) is null
              or (coalesce(slot_start,ticket_created_at)>=${day.dayStart}::timestamptz-interval '1 day'
                and coalesce(slot_start,ticket_created_at)<${day.dayEnd}))
          ) e order by at,id limit ${MAX_ROWS + 1}`;
        const sessions =
          await tx`select id,ticket_id,queue_id,assignment_id,operator_id,started_at,ended_at,outcome,start_known
          from operations_service_sessions where org_id=${orgId} and started_at<${day.dayEnd}
          and (ended_at is null or ended_at>=${day.dayStart}) limit ${MAX_ROWS + 1}`;
        const operators =
          await tx`select staff.operator_id id,coalesce(nullif(concat_ws(' ',p.first_name,p.last_name),''),'Former operator') name
          from (select operator_id from operations_eligibility where org_id=${orgId}
          and effective_from<${day.dayEnd} and (effective_to is null or effective_to>=${day.dayStart})
          union select operator_id from operator_shifts where org_id=${orgId} and started_at<${day.dayEnd}
          and (ended_at is null or ended_at>=${day.dayStart})
          union select operator_id from operations_service_sessions where org_id=${orgId} and started_at<${day.dayEnd}
          and (ended_at is null or ended_at>=${day.dayStart})
          union select (data->>'operator_id')::uuid from operations_config where org_id=${orgId} and kind='membership'
          and effective_from<${day.dayEnd} and (effective_to is null or effective_to>=${day.dayStart})) staff
          left join profiles p on p.id=staff.operator_id where staff.operator_id is not null limit ${MAX_ROWS + 1}`;
        const [coverage] =
          await tx`select greatest(min(effective_from),(select started_at from operations_history_epoch)) start from operations_config where org_id=${orgId}`;
        if (
          [zones, config, eligibility, shifts, availability, events, sessions, operators].some(
            (rows) => rows.length > MAX_ROWS,
          )
        )
          return { error: 'operations_payload_limit' };
        const payload = {
          orgId,
          timezone,
          date,
          today: clock.today,
          latestDate,
          serverNow: clock.server_now,
          nextDayAvailableAt: notStarted
            ? new Date(opening ?? clock.tomorrow).toISOString()
            : undefined,
          ...day,
          coverageStart: coverage?.start ?? day.now,
          config,
          eligibility,
          shifts,
          availability,
          events,
          sessions,
          operators,
        };
        if (req.query.locale) {
          // Only the assignments actually present in this payload are looked
          // up: the previous org-wide scan read every translation row of the
          // org on every request, including days with no assignment config.
          const assignmentIds = [
            ...new Set(
              config.filter((row) => row.kind === 'assignment').map((row) => row.entity_id),
            ),
          ];
          const translations = assignmentIds.length
            ? await tx<{ assignment_id: string; name: string }[]>`
                select t.assignment_id, t.name from queue_assignment_translations t
                where t.locale = ${req.query.locale} and nullif(t.name, '') is not null
                  and t.assignment_id in ${sql(assignmentIds)}`
            : [];
          const names = new Map(translations.map((row) => [row.assignment_id, row.name]));
          for (const row of config) {
            const translated = row.kind === 'assignment' ? names.get(row.entity_id) : undefined;
            if (translated) row.data = { ...row.data, name: translated };
          }
        }
        const normalized = JSON.parse(JSON.stringify(payload)) as OperationsTimeline;
        normalized.historyStatus = queueHistoryCoverage(
          normalized,
          new Date(normalized.dayStart).getTime(),
          new Date(normalized.now).getTime(),
          req.query.queueId,
        );
        // One serialization serves both the payload cap and the response.
        const serialized = JSON.stringify(normalized);
        if (serialized.length > 4000000) return { error: 'operations_payload_limit' };
        // Normalize Postgres Date values into the same ISO contract used on the client.
        return normalized;
      });
      if ('error' in result)
        return reply
          .code(['future_date', 'day_not_started'].includes(result.error) ? 400 : 409)
          .send(result);
      return result;
    },
  );
}
