import type { FastifyInstance } from 'fastify';

import { getEntitlements } from '../lib/entitlements';
import {
  claimOffer,
  deactivateWatch,
  declineOffer,
  getActiveWatch,
  getDayOccupancy,
  getDensity,
  getOccupancy,
  listMyOffers,
  saveWatch,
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

/**
 * Subscriber freed-slot alerts + range picker (J3).
 *
 * The picker lives in the booking flow. It needs three things: the occupancy of
 * the slots it draws (grey out the full ones), the density of the range the user
 * has selected ("N others want these same slots"), and a watch to persist the
 * range. The offer endpoints are where the FIFO cascade becomes visible to the
 * user: claim or decline the slot that freed up for them.
 *
 * Every route is requireAuth; the watch/offer tables are backend-only, so this
 * is the only way in. Whether the account may use any of it is the consumer
 * `freed_slots` entitlement.
 */
export async function freedSlotRoutes(app: FastifyInstance) {
  async function entitled(userId: string): Promise<boolean> {
    const ent = await getEntitlements(userId, 'consumer');
    return ent.features.freed_slots === true;
  }

  app.get<{ Params: { queueId: string } }>(
    '/api/queues/:queueId/slot-watch',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await entitled(request.userId))) {
        return reply.code(403).send({ error: 'subscription_required' });
      }
      const watch = await getActiveWatch(request.params.queueId, request.userId);
      const offers = (await listMyOffers(request.userId)).filter(
        (o) => o.queue_id === request.params.queueId,
      );
      return { watch, offers };
    },
  );

  app.put<{
    Params: { queueId: string };
    Body: { rangeStart?: string; rangeEnd?: string; autoApply?: boolean };
  }>('/api/queues/:queueId/slot-watch', { preHandler: app.requireAuth }, async (request, reply) => {
    if (!(await entitled(request.userId))) {
      return reply.code(403).send({ error: 'subscription_required' });
    }
    const { rangeStart, rangeEnd } = request.body ?? {};
    if (!rangeStart || !rangeEnd) return reply.code(400).send({ error: 'range_required' });
    const start = new Date(rangeStart);
    const end = new Date(rangeEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return reply.code(400).send({ error: 'invalid_range' });
    }
    if (end <= start) return reply.code(400).send({ error: 'invalid_range' });
    if (end.getTime() - start.getTime() > 60 * 86400000) {
      return reply.code(400).send({ error: 'range_too_large' });
    }
    const watch = await saveWatch(
      request.params.queueId,
      request.userId,
      start,
      end,
      request.body?.autoApply === true,
    );
    return { watch };
  });

  app.delete<{ Params: { queueId: string } }>(
    '/api/queues/:queueId/slot-watch',
    { preHandler: app.requireAuth },
    async (request) => {
      await deactivateWatch(request.params.queueId, request.userId);
      return { success: true };
    },
  );

  /** Live occupancy for the picker grid (full slots are greyed out). */
  app.post<{ Params: { queueId: string }; Body: { slots?: unknown } }>(
    '/api/queues/:queueId/occupancy',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const slots = parseSlots(request.body?.slots);
      if (!slots) return reply.code(400).send({ error: 'invalid_slots' });
      return { slots: await getOccupancy(request.params.queueId, slots) };
    },
  );

  /** Per-day active-ticket counts, for the day-granularity picker. */
  app.post<{ Params: { queueId: string }; Body: { days?: unknown } }>(
    '/api/queues/:queueId/day-occupancy',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const days = parseSlots(request.body?.days);
      if (!days) return reply.code(400).send({ error: 'invalid_days' });
      return { days: await getDayOccupancy(request.params.queueId, days) };
    },
  );

  /** Density of the selected range: users applied / selected slots. */
  app.post<{ Params: { queueId: string }; Body: { slots?: unknown } }>(
    '/api/queues/:queueId/slot-density',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await entitled(request.userId))) {
        return reply.code(403).send({ error: 'subscription_required' });
      }
      const slots = parseSlots(request.body?.slots);
      if (!slots) return reply.code(400).send({ error: 'invalid_slots' });
      return getDensity(request.params.queueId, request.userId, slots);
    },
  );

  app.get('/api/offers', { preHandler: app.requireAuth }, async (request) => {
    const offers = await listMyOffers(request.userId);
    return { offers };
  });

  app.post<{ Params: { id: string } }>(
    '/api/offers/:id/claim',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await claimOffer(request.userId, request.params.id);
      if (!result.ok) {
        const code = result.code === 'forbidden' ? 403 : result.code === 'not_found' ? 404 : 409;
        return reply.code(code).send({ error: result.error });
      }
      return { success: true };
    },
  );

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
