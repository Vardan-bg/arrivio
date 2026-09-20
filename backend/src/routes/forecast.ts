import type { FastifyInstance } from 'fastify';

import { getForecast } from '../lib/forecast';
import { getEntitlements } from '../lib/entitlements';

/**
 * Queue drift estimate.
 *
 * This started as a "best time to come" feature (J2), which only makes sense for
 * walk-in queues: a place with no appointments, where arriving later is a real
 * choice. The product has no walk-in mode — only scheduled booking and
 * attendance — so the customer already holds a fixed slot and must not be nudged
 * elsewhere.
 *
 * What remains useful is the expected shift around a slot ("the queue may drift
 * by ~N min"), shown to consumer subscribers (`forecast_personal`). Without that
 * entitlement the response is locked and the UI stays silent.
 *
 * Readable with an optional token so the same URL serves anonymous and signed-in
 * callers.
 */
export async function forecastRoutes(app: FastifyInstance) {
  app.get<{ Params: { queueId: string } }>(
    '/api/queues/:queueId/forecast',
    { preHandler: app.optionalAuth },
    async (request, reply) => {
      const { queueId } = request.params;
      const forecast = await getForecast(queueId);
      if (!forecast) return reply.code(404).send({ error: 'queue_not_found' });

      const ent = await getEntitlements(request.userId, 'consumer');
      const unlocked = ent.features.forecast_personal === true;

      return {
        queueId: forecast.queueId,
        timezone: forecast.timezone,
        // The drift figure is how long one visit typically takes: a slot can be
        // pushed by roughly that much when the queue is running behind.
        driftSeconds: forecast.avgServiceSeconds,
        waitingAhead: forecast.now.waitingAhead,
        activeOperators: forecast.now.activeOperators,
        samples: forecast.samples,
        unlocked,
      };
    },
  );
}
