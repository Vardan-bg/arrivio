import type { FastifyInstance } from 'fastify';

import { getEntitlements } from '../lib/entitlements';
import {
  claimOffer,
  deactivateWatch,
  declineOffer,
  getDayOccupancy,
  getDensity,
  getOccupancy,
  getWatch,
  listMyOffers,
  listMyWatches,
  saveWatch,
  searchOpenSlots,
  setWatchReAlert,
  WATCHES_PER_MONTH,
  watchQuotaUsed,
} from '../lib/freedSlots';

/** A slot list from the client: the instants the picker generated. */
function parseSlots(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const v of value) {
    if (typeof v !== 'string') return null;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return null;
    out.push(d.toISOString());
    if (out.length > 500) return null;
  }
  return out;
}

function parseAssignment(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * Subscriber freed-slot alerts + range picker (J3), scoped to a **service**
 * (leaf assignment). Availability, watches and offers are all per service, so a
 * slot can be full for one service while free for another.
 *
 * Every route is requireAuth; the watch/offer tables are backend-only. Whether
 * the account may use any of it is the consumer `freed_slots` entitlement, and
 * the number of watches is capped per month.
 */
export async function freedSlotRoutes(app: FastifyInstance) {
  async function entitled(userId: string): Promise<boolean> {
    const ent = await getEntitlements(userId, 'consumer');
    return ent.features.freed_slots === true;
  }

  app.get<{ Params: { queueId: string }; Querystring: { assignmentId?: string } }>(
    '/api/queues/:queueId/slot-watch',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await entitled(request.userId))) {
        return reply.code(403).send({ error: 'subscription_required' });
      }
      const assignmentId = parseAssignment(request.query.assignmentId);
      const watch = await getWatch(request.params.queueId, request.userId, assignmentId);
      const offers = (await listMyOffers(request.userId)).filter(
        (o) => o.queue_id === request.params.queueId,
      );
      const used = await watchQuotaUsed(request.userId);
      return { watch, offers, quota: { used, limit: WATCHES_PER_MONTH } };
    },
  );

  app.put<{
    Params: { queueId: string };
    Body: {
      assignmentId?: string | null;
      rangeStart?: string;
      rangeEnd?: string;
      autoApply?: boolean;
      reAlert?: boolean;
    };
  }>('/api/queues/:queueId/slot-watch', { preHandler: app.requireAuth }, async (request, reply) => {
    if (!(await entitled(request.userId))) {
      return reply.code(403).send({ error: 'subscription_required' });
    }
    const { rangeStart, rangeEnd } = request.body ?? {};
    if (!rangeStart || !rangeEnd) return reply.code(400).send({ error: 'range_required' });
    const start = new Date(rangeStart);
    const end = new Date(rangeEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      return reply.code(400).send({ error: 'invalid_range' });
    }
    if (end.getTime() - start.getTime() > 60 * 86400000) {
      return reply.code(400).send({ error: 'range_too_large' });
    }
    const result = await saveWatch(
      request.params.queueId,
      request.userId,
      parseAssignment(request.body?.assignmentId),
      start,
      end,
      request.body?.autoApply === true,
      request.body?.reAlert === true,
    );
    if (!result.ok) {
      return reply.code(403).send({ error: result.code, message: result.error });
    }
    return { watch: result.watch };
  });

  /**
   * (Re-)run the freed-slot search for a range: offer any listed slot that is
   * open for the service, FIFO. Called when a watch is (re-)armed so an already
   * free slot in range is offered at once instead of waiting for a release.
   */
  app.post<{
    Params: { queueId: string };
    Body: { assignmentId?: string | null; slots?: unknown };
  }>(
    '/api/queues/:queueId/slot-watch/search',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await entitled(request.userId))) {
        return reply.code(403).send({ error: 'subscription_required' });
      }
      const slots = parseSlots(request.body?.slots);
      if (!slots) return reply.code(400).send({ error: 'invalid_slots' });
      const offered = await searchOpenSlots(
        request.params.queueId,
        parseAssignment(request.body?.assignmentId),
        slots,
      );
      return { offered };
    },
  );

  app.delete<{ Params: { queueId: string }; Querystring: { assignmentId?: string } }>(
    '/api/queues/:queueId/slot-watch',
    { preHandler: app.requireAuth },
    async (request) => {
      await deactivateWatch(
        request.params.queueId,
        request.userId,
        parseAssignment(request.query.assignmentId),
      );
      return { success: true };
    },
  );

  /** Live occupancy for the picker grid (per service). */
  app.post<{
    Params: { queueId: string };
    Body: { assignmentId?: string | null; slots?: unknown };
  }>('/api/queues/:queueId/occupancy', { preHandler: app.requireAuth }, async (request, reply) => {
    const slots = parseSlots(request.body?.slots);
    if (!slots) return reply.code(400).send({ error: 'invalid_slots' });
    return {
      slots: await getOccupancy(
        request.params.queueId,
        parseAssignment(request.body?.assignmentId),
        slots,
      ),
    };
  });

  /** Per-day active-ticket counts for one service. */
  app.post<{
    Params: { queueId: string };
    Body: { assignmentId?: string | null; days?: unknown };
  }>(
    '/api/queues/:queueId/day-occupancy',
    // The public booking date grid needs availability before sign-in; this
    // payload is queue-scoped slot availability and contains no user data.
    { preHandler: app.optionalAuth },
    async (request, reply) => {
      const days = parseSlots(request.body?.days);
      if (!days) return reply.code(400).send({ error: 'invalid_days' });
      return {
        days: await getDayOccupancy(
          request.params.queueId,
          parseAssignment(request.body?.assignmentId),
          days,
        ),
      };
    },
  );

  /** Density of the selected range: users applied / selected slots. */
  app.post<{
    Params: { queueId: string };
    Body: { assignmentId?: string | null; slots?: unknown };
  }>(
    '/api/queues/:queueId/slot-density',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await entitled(request.userId))) {
        return reply.code(403).send({ error: 'subscription_required' });
      }
      const slots = parseSlots(request.body?.slots);
      if (!slots) return reply.code(400).send({ error: 'invalid_slots' });
      return getDensity(
        request.params.queueId,
        request.userId,
        parseAssignment(request.body?.assignmentId),
        slots,
      );
    },
  );

  app.get('/api/offers', { preHandler: app.requireAuth }, async (request) => {
    const offers = await listMyOffers(request.userId);
    return { offers };
  });

  /** All active watches + quota, for the "my watches" management screen. */
  app.get('/api/watches', { preHandler: app.requireAuth }, async (request) => {
    const watches = await listMyWatches(request.userId);
    const used = await watchQuotaUsed(request.userId);
    return { watches, quota: { used, limit: WATCHES_PER_MONTH } };
  });

  /** Toggle the repeating alarm for one alert (claim-page switch). */
  app.patch<{ Params: { id: string }; Body: { reAlert?: boolean } }>(
    '/api/watches/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { reAlert } = request.body ?? {};
      if (typeof reAlert !== 'boolean') {
        return reply.code(400).send({ error: 'reAlert must be a boolean' });
      }
      const watch = await setWatchReAlert(request.userId, request.params.id, reAlert);
      if (!watch) return reply.code(404).send({ error: 'watch_not_found' });
      return { watch };
    },
  );

  app.post<{
    Params: { id: string };
    Body: { slotStart?: string; slotEnd?: string };
  }>('/api/offers/:id/claim', { preHandler: app.requireAuth }, async (request, reply) => {
    // Optional override: the user picked a slot other than the reserved one —
    // book that instead and spend the claim anyway.
    let target: { start: Date; end: Date } | undefined;
    if (request.body?.slotStart) {
      const start = new Date(request.body.slotStart);
      const end = request.body.slotEnd ? new Date(request.body.slotEnd) : null;
      if (Number.isNaN(start.getTime()) || (end && Number.isNaN(end.getTime()))) {
        return reply.code(400).send({ error: 'invalid_slot' });
      }
      target = { start, end: end ?? new Date(start.getTime() + 30 * 60_000) };
    }
    const result = await claimOffer(request.userId, request.params.id, target);
    if (!result.ok) {
      const code = result.code === 'forbidden' ? 403 : result.code === 'not_found' ? 404 : 409;
      return reply.code(code).send({ error: result.code, message: result.error });
    }
    return { success: true };
  });

  app.post<{ Params: { id: string } }>(
    '/api/offers/:id/decline',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await declineOffer(request.userId, request.params.id);
      if (!result.ok) {
        const code = result.code === 'forbidden' ? 403 : result.code === 'not_found' ? 404 : 409;
        return reply.code(code).send({ error: result.error });
      }
      return { success: true };
    },
  );
}
