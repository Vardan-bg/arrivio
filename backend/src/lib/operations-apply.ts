import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { sql } from '../db';
import { hasFeature } from './entitlements';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Change = { operatorId: string; add: string[]; remove: string[] };
function parseChanges(input: unknown): Change[] | null {
  if (!Array.isArray(input) || !input.length || input.length > 100) return null;
  const seen = new Set<string>();
  const rows: Change[] = [];
  for (const c of input) {
    if (
      !c ||
      typeof c.operatorId !== 'string' ||
      !uuid.test(c.operatorId) ||
      seen.has(c.operatorId)
    )
      return null;
    if (
      ![c.add, c.remove].every(
        (a) =>
          Array.isArray(a) &&
          a.length <= 100 &&
          a.every((id: unknown) => typeof id === 'string' && uuid.test(id)),
      )
    )
      return null;
    const add = [...new Set<string>(c.add)].sort(),
      remove = [...new Set<string>(c.remove)].sort();
    if ((!add.length && !remove.length) || add.some((id) => remove.includes(id))) return null;
    seen.add(c.operatorId);
    rows.push({ operatorId: c.operatorId, add, remove });
  }
  return rows.sort((a, b) => a.operatorId.localeCompare(b.operatorId));
}

/** Apply explicit deltas to LIVE coverage, never replace it with a historical
 * snapshot. Both endpoints build the same review under the same transaction.
 * Existing temporal triggers record only actual link changes; tickets/sessions
 * and shifts are never rewritten. No scheduling or automatic rollback implied. */
export async function operationsApplyRoutes(app: FastifyInstance) {
  for (const action of ['preview', 'apply'] as const) {
    app.post<{ Params: { queueId: string }; Body: { changes?: unknown; revision?: string } }>(
      `/api/queues/:queueId/operations/configuration/${action}`,
      { preHandler: app.requireAuth },
      async (req, reply) => {
        const queueId = req.params.queueId,
          changes = parseChanges(req.body?.changes);
        if (!uuid.test(queueId) || !changes)
          return reply.code(400).send({ error: 'invalid_changes' });
        const [scope] = await sql`
          select q.organization_id from queues q join organizations o on o.id=q.organization_id
          where q.id=${queueId} and q.owner_id=${req.userId} and o.owner_id=${req.userId}`;
        if (!scope) return reply.code(403).send({ error: 'forbidden' });
        if (!(await hasFeature(req.userId, 'owner', 'operations_overview')))
          return reply.code(402).send({ error: 'premium_required' });
        try {
          const result = await sql.begin(async (tx) => {
            await tx`set local lock_timeout = '3s'`;
            const requestedIds = changes.flatMap((c) => [...c.add, ...c.remove]);
            const sharedChanges =
              await tx`select 1 from queue_assignments where id=any(${requestedIds}) and scope='org' limit 1`;
            const affected = await tx`select id from queues where id=${queueId}
              or (${sharedChanges.length > 0} and organization_id=${scope.organization_id}) order by id limit 501`;
            if (affected.length > 500) return { error: 'scope_too_large' };
            // Same order as booking/status transitions: queue locks first. A
            // service taking the old link finishes starting before application;
            // one starting afterwards sees the new eligibility, without a race.
            await tx`select pg_advisory_xact_lock(hashtextextended(id::text,0))
              from (select unnest(${affected.map((q) => q.id)}::uuid[]) id order by 1) ordered`;
            // Rare owner action: serialize the small current-link write, including
            // legacy API/RPC/PostgREST writers which do not take a shared advisory
            // lock. Ordinary reads/service transitions remain unblocked. Table
            // lock is held only for this bounded transaction, never UI review.
            await tx`lock table operator_assignments in share row exclusive mode`;
            const queues = await tx`
              select id, owner_id, status from queues where organization_id=${scope.organization_id} order by id limit 501 for share`;
            if (queues.length > 500) return { error: 'scope_too_large' };
            const [org] =
              await tx`select owner_id from organizations where id=${scope.organization_id} for share`;
            const queue = queues.find((q) => q.id === queueId);
            if (org?.owner_id !== req.userId || queue?.owner_id !== req.userId)
              return { error: 'forbidden' };
            if (queue.status !== 'active') return { error: 'queue_inactive' };
            const assignments = await tx`
              select id, name, scope, queue_id, archived_at from queue_assignments
              where queue_id=${queueId} or (scope='org' and organization_id=${scope.organization_id})
              order by id for share`;
            const members = await tx`
              select qo.queue_id, qo.operator_id, qo.status from queue_operators qo
              join queues q on q.id=qo.queue_id where q.organization_id=${scope.organization_id}
              order by qo.queue_id,qo.operator_id for share of qo`;
            const assignmentIds = assignments.map((a) => a.id as string);
            const links = assignmentIds.length
              ? await tx`
              select operator_id,assignment_id from operator_assignments
              where assignment_id=any(${assignmentIds}) order by operator_id,assignment_id`
              : [];
            const active = new Map(
              queues.map((q) => [q.id as string, new Set<string>([q.owner_id])]),
            );
            for (const m of members)
              if (m.status === 'active') active.get(m.queue_id)?.add(m.operator_id);
            const canServe = (operator: string, q: (typeof queues)[number]) =>
              active.get(q.id)?.has(operator) ?? false;
            const next = links.map((l) => ({
              operator_id: l.operator_id as string,
              assignment_id: l.assignment_id as string,
            }));
            const profiles =
              await tx`select id,first_name,last_name from profiles where id=any(${changes.map((c) => c.operatorId)})`;
            const review = [];
            for (const c of changes) {
              if (!canServe(c.operatorId, queue)) return { error: 'operator_inactive' };
              const categories = [...c.add, ...c.remove].map((id) =>
                assignments.find((a) => a.id === id),
              );
              if (categories.some((a) => !a || a.archived_at))
                return { error: 'assignment_unavailable' };
              if (
                categories.some((a) => a?.scope === 'org') &&
                queues.some((q) => q.owner_id !== req.userId)
              )
                return { error: 'shared_scope_forbidden' };
              const before = links
                .filter((l) => l.operator_id === c.operatorId)
                .map((l) => l.assignment_id as string);
              for (const id of c.remove) {
                const i = next.findIndex(
                  (l) => l.operator_id === c.operatorId && l.assignment_id === id,
                );
                if (i >= 0) next.splice(i, 1);
              }
              for (const id of c.add)
                if (!next.some((l) => l.operator_id === c.operatorId && l.assignment_id === id))
                  next.push({ operator_id: c.operatorId, assignment_id: id });
              const profile = profiles.find((p) => p.id === c.operatorId);
              review.push({
                operatorId: c.operatorId,
                name: [profile?.first_name, profile?.last_name].filter(Boolean).join(' '),
                add: c.add
                  .filter((id) => !before.includes(id))
                  .map((id) => ({ id, name: assignments.find((a) => a.id === id)!.name })),
                remove: c.remove
                  .filter((id) => before.includes(id))
                  .map((id) => ({ id, name: assignments.find((a) => a.id === id)!.name })),
              });
            }
            // Check coverage after the ENTIRE batch so handoffs are atomic. Org
            // categories are checked separately in every affected live queue.
            const removedIds = new Set(changes.flatMap((c) => c.remove));
            const byCategory = (rows: typeof next) => {
              const map = new Map<string, Set<string>>();
              for (const r of rows) {
                if (!map.has(r.assignment_id)) map.set(r.assignment_id, new Set());
                map.get(r.assignment_id)!.add(r.operator_id);
              }
              return map;
            };
            const beforeCoverage = byCategory(links as typeof next),
              afterCoverage = byCategory(next);
            // Only removals can lose coverage. Do not rescan every unrelated
            // category × queue × membership for a small additive recommendation.
            for (const a of assignments.filter((a) => !a.archived_at && removedIds.has(a.id))) {
              for (const q of queues.filter((q) =>
                a.scope === 'org' ? q.status === 'active' : q.id === queueId,
              )) {
                const covered = (map: typeof beforeCoverage) =>
                  [...(map.get(a.id) ?? [])].some((op) => canServe(op, q));
                if (covered(beforeCoverage) && !covered(afterCoverage))
                  return { error: 'uncovered_assignment' };
              }
            }
            const revision = createHash('sha256')
              .update(JSON.stringify({ queueId, changes, queues, assignments, members, links }))
              .digest('hex');
            const changed = review.some((r) => r.add.length || r.remove.length);
            const shared = changes.some((c) =>
              [...c.add, ...c.remove].some(
                (id) => assignments.find((a) => a.id === id)?.scope === 'org',
              ),
            );
            if (action === 'preview')
              return {
                revision,
                changed,
                operators: review,
                affectedQueues: shared ? queues.length : 1,
              };
            if (req.body.revision !== revision) return { error: 'configuration_changed' };
            const additions: {
              operator_id: string;
              assignment_id: string;
              queue_id: string | null;
            }[] = [];
            for (const c of changes) {
              if (c.remove.length)
                await tx`delete from operator_assignments where operator_id=${c.operatorId} and assignment_id=any(${c.remove})`;
              for (const id of c.add) {
                const a = assignments.find((a) => a.id === id)!;
                additions.push({
                  operator_id: c.operatorId,
                  assignment_id: id,
                  queue_id: a.scope === 'queue' ? queueId : null,
                });
              }
            }
            if (additions.length)
              // `on conflict do nothing` only deduplicates queue-scoped rows:
              // the unique index treats NULL queue_id as distinct, so org-scope
              // additions never conflict. `links` was read under the table lock
              // and deduplicated in memory above, which is what keeps this
              // insert idempotent for org-scope links.
              await tx`insert into operator_assignments ${tx(additions, 'operator_id', 'assignment_id', 'queue_id')} on conflict do nothing`;
            // Reuse the existing queue invalidation transport; this is a signal,
            // never a fabricated ticket/history event. Delivered after commit.
            if (changed)
              await tx`select pg_notify('arrivio_ticket_change',json_build_object('queue_id',id,'event','staffing')::text)
              from unnest(${affected.map((q) => q.id)}::uuid[]) id`;
            return { applied: true, changed, effectiveAt: new Date().toISOString() };
          });
          if ('error' in result)
            return reply
              .code(
                result.error === 'forbidden' || result.error === 'shared_scope_forbidden'
                  ? 403
                  : 409,
              )
              .send(result);
          return result;
        } catch (e) {
          if (
            (e as { code?: string }).code === '55P03' ||
            (e as { code?: string }).code === '40P01'
          )
            return reply.code(409).send({ error: 'configuration_busy' });
          throw e;
        }
      },
    );
  }
}
