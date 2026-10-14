import type { FastifyInstance } from 'fastify';

import { listMyPlaces } from '../lib/places';

/**
 * "My places" (J5) — one authenticated read over the account's bookings,
 * upcoming attendance registrations and freed-slot watches. Authorization is
 * implicit: the aggregate is scoped to `request.userId`, reusing the same
 * backend reads and ownership rules as the individual screens.
 */
export async function placeRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { locale?: string } }>(
    '/api/me/places',
    { preHandler: app.requireAuth },
    async (request) => {
      const places = await listMyPlaces(request.userId, request.query.locale);
      return { places };
    },
  );
}
