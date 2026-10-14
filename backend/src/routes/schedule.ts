import type { FastifyInstance } from 'fastify';

import { getDaySchedule } from '../lib/schedule';

/**
 * Live schedule state behind the booking-time delay forecast.
 *
 * The forecast itself is computed on the client from this anonymized snapshot:
 * the client simulates its service's open bookings against the service's
 * parallel capacity. No names, contacts or user references are exposed; like
 * the occupancy routes (which slot availability already uses), the caller must
 * be signed in.
 */
export async function scheduleRoutes(app: FastifyInstance) {
  app.get<{
    Params: { queueId: string };
    Querystring: { assignmentId?: string; before?: string };
  }>(
    '/api/queues/:queueId/day-schedule',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const before = request.query.before ? new Date(request.query.before) : null;
      if (!before || Number.isNaN(before.getTime())) {
        return reply.code(400).send({ error: 'invalid_before' });
      }
      const assignmentId =
        typeof request.query.assignmentId === 'string' && request.query.assignmentId.length > 0
          ? request.query.assignmentId
          : null;
      const bookings = await getDaySchedule(
        request.params.queueId,
        assignmentId,
        before.toISOString(),
      );
      return { bookings };
    },
  );
}
