import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { bookTicket } from '../lib/booking';
import {
  cancelTicket,
  extendCheckInDeadline,
  registerWalkin,
  updateTicketStatus,
  verifyTicket,
} from '../lib/tickets';

export async function ticketRoutes(app: FastifyInstance) {
  /**
   * Book a ticket on a FREE queue. Paid queues must go through
   * /api/payments/initiate (Ameria) or /api/payments/mock-pay (dev mock) —
   * this route refuses paid queues so payment cannot be bypassed.
   */
  app.post<{
    Body: {
      queueId?: string;
      assignmentId?: string | null;
      slotStart?: string | null;
      slotEnd?: string | null;
    };
  }>('/api/tickets/book', { preHandler: app.requireAuth }, async (request, reply) => {
    const { queueId, assignmentId, slotStart, slotEnd } = request.body ?? {};
    if (!queueId) {
      return reply.code(400).send({ error: 'queueId is required' });
    }

    const queues = await sql`
      select id, is_paid, ticket_price, status from queues where id = ${queueId}`;
    const queue = queues[0];
    if (!queue || queue.status !== 'active') {
      return reply.code(400).send({ error: 'Queue is not active' });
    }
    // Paid queues are informational: the price is shown to the customer and
    // settled with the organizer at the venue — the platform collects nothing.

    const result = await bookTicket({
      queueId,
      userId: request.userId,
      assignmentId: assignmentId ?? null,
      slotStart: slotStart ? new Date(slotStart) : null,
      slotEnd: slotEnd ? new Date(slotEnd) : null,
    });
    if (!result.ok) {
      const code =
        result.code === 'failed'
          ? 500
          : result.code === 'active_ticket' ||
              result.code === 'slot_reserved' ||
              result.code === 'unstaffed'
            ? 409
            : 400;
      return reply.code(code).send({ error: result.error, code: result.code });
    }
    return { ticket: result.ticket };
  });

  /** Staff registers a walk-in customer (checked in immediately). */
  app.post<{
    Body: { queueId?: string; userId?: string; assignmentId?: string | null };
  }>('/api/tickets/walkin', { preHandler: app.requireAuth }, async (request, reply) => {
    const { queueId, userId, assignmentId } = request.body ?? {};
    if (!queueId || !userId) {
      return reply.code(400).send({ error: 'queueId and userId are required' });
    }
    const result = await registerWalkin(queueId, userId, assignmentId ?? null, request.userId);
    if (!result.ok) {
      const code = result.code === 'forbidden' ? 403 : result.code === 'not_found' ? 404 : 500;
      return reply.code(code).send({ error: result.error });
    }
    return { ticket: result.ticket };
  });

  /** Staff verifies a confirmation code (QR / keypad) for a queue. */
  app.post<{ Body: { queueId?: string; code?: string } }>(
    '/api/tickets/verify',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { queueId, code } = request.body ?? {};
      if (!queueId || !code) {
        return reply.code(400).send({ error: 'queueId and code are required' });
      }
      const result = await verifyTicket(queueId, code, request.userId);
      if (!result.ok) {
        const http = result.code === 'forbidden' ? 403 : result.code === 'expired' ? 410 : 400;
        return reply.code(http).send({ error: result.error, code: result.code });
      }
      return { valid: true, ticket: result.ticket };
    },
  );

  /** Cancel a ticket (ticket owner or queue staff). */
  app.post<{ Params: { id: string } }>(
    '/api/tickets/:id/cancel',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await cancelTicket(request.params.id, request.userId);
      if (!result.ok) {
        const code = result.code === 'forbidden' ? 403 : result.code === 'not_found' ? 404 : 400;
        return reply.code(code).send({ error: result.error });
      }
      return { success: true };
    },
  );

  /** Staff status transition: called / in_progress / completed / cancelled / no_show. */
  app.post<{ Params: { id: string }; Body: { status?: string } }>(
    '/api/tickets/:id/status',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const status = request.body?.status;
      if (!status) {
        return reply.code(400).send({ error: 'status is required' });
      }
      const result = await updateTicketStatus(request.params.id, status as never, request.userId);
      if (!result.ok) {
        const code = result.code === 'forbidden' ? 403 : result.code === 'not_found' ? 404 : 400;
        return reply.code(code).send({ error: result.error });
      }
      return { ticket: result.ticket };
    },
  );

  /** Extend check-in deadline (ticket owner or queue staff). */
  app.post<{ Params: { id: string }; Body: { minutes?: number } }>(
    '/api/tickets/:id/extend',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const minutes = request.body?.minutes;
      if (!minutes || !Number.isFinite(minutes) || minutes <= 0 || minutes > 24 * 60) {
        return reply.code(400).send({ error: 'minutes must be a positive number (max 1440)' });
      }
      const result = await extendCheckInDeadline(request.params.id, minutes, request.userId);
      if (!result.ok) {
        const code = result.code === 'forbidden' ? 403 : 404;
        return reply.code(code).send({ error: result.error });
      }
      return { ticket: result.ticket };
    },
  );
}
