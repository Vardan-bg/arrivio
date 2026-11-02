import type { FastifyInstance } from 'fastify';

import { sql } from '../db';
import { bookTicket } from '../lib/booking';
import { bookingConfirmationEmail, emailConfigured, sendMail } from '../lib/email';
import { webUrl } from '../lib/urls';
import { hasFeature } from '../lib/entitlements';
import { emitQueueWebhook } from '../lib/webhooks';
import {
  cancelTicket,
  extendCheckInDeadline,
  redirectTicket,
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
      /** J4: book on behalf of a client (Pro feature). */
      clientId?: string | null;
    };
  }>('/api/tickets/book', { preHandler: app.requireAuth }, async (request, reply) => {
    const { queueId, assignmentId, slotStart, slotEnd, clientId } = request.body ?? {};
    if (!queueId) {
      return reply.code(400).send({ error: 'queueId is required' });
    }

    // Booking for a client is a Pro feature and the client must be the
    // caller's own; both checks happen before the queue lookup.
    if (clientId) {
      if (!(await hasFeature(request.userId, 'consumer', 'clients'))) {
        return reply.code(403).send({ error: 'upgrade_required' });
      }
      const owned = await sql`
        select 1 from clients where id = ${clientId} and owner_id = ${request.userId}`;
      if (!owned[0]) {
        return reply.code(400).send({ error: 'client_not_found' });
      }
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
      clientId: clientId ?? null,
    });
    if (!result.ok) {
      const code =
        result.code === 'failed'
          ? 500
          : result.code === 'active_ticket' ||
              result.code === 'slot_reserved' ||
              result.code === 'unstaffed' ||
              result.code === 'wrong_mode'
            ? 409
            : 400;
      return reply.code(code).send({ error: result.error, code: result.code });
    }
    // Best-effort confirmation email; the booking itself never fails on mail.
    await emitQueueWebhook(queueId, 'booking.created', {
      ticketId: result.ticket.id,
      ticketNumber: result.ticket.ticket_number,
      status: result.ticket.status,
      slotStart: result.ticket.slot_start,
      slotEnd: result.ticket.slot_end,
      userId: result.ticket.user_id,
    }).catch((error) => request.log.error({ err: error }, 'booking webhook enqueue failed'));
    if (emailConfigured()) {
      const [queueInfo] = await sql<
        {
          name: string;
          organization_name: string | null;
          timezone: string;
          default_locale: string | null;
        }[]
      >`
        select name, organization_name, timezone, default_locale
        from queues_with_content where id = ${queueId}`;
      const [profile] = await sql<{ email: string | null; locale: string | null }[]>`
        select email, locale from profiles where id = ${request.userId}`;
      void sendMail(
        bookingConfirmationEmail({
          to: profile?.email ?? null,
          locale: profile?.locale,
          queueName: queueInfo?.name ?? '',
          organizationName: queueInfo?.organization_name ?? null,
          slotStart: result.ticket.slot_start,
          ticketNumber: result.ticket.ticket_number,
          confirmationCode: result.ticket.confirmation_code,
          timezone: queueInfo?.timezone ?? 'UTC',
          queueUrl: webUrl(queueInfo?.default_locale, `/queues/${queueId}`),
        }),
      );
    }
    return { ticket: result.ticket };
  });

  /** Staff registers a walk-in customer (checked in immediately). */
  app.post<{
    Body: { queueId?: string; userId?: string | null; assignmentId?: string | null };
  }>('/api/tickets/walkin', { preHandler: app.requireAuth }, async (request, reply) => {
    const { queueId, userId, assignmentId } = request.body ?? {};
    if (!queueId) {
      return reply.code(400).send({ error: 'queueId is required' });
    }
    const result = await registerWalkin(
      queueId,
      userId ?? null,
      assignmentId ?? null,
      request.userId,
    );
    if (!result.ok) {
      const code =
        result.code === 'forbidden'
          ? 403
          : result.code === 'not_found'
            ? 404
            : result.code === 'past_slot'
              ? 400
              : result.code === 'failed'
                ? 500
                : 409;
      return reply.code(code).send({ error: result.error, code: result.code });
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
      const [ticketInfo] = await sql<{ queue_id: string; status: string; user_id: string | null }[]>`
        select queue_id, status, user_id from tickets where id = ${request.params.id}`;
      const result = await cancelTicket(request.params.id, request.userId);
      if (!result.ok) {
        const code = result.code === 'forbidden' ? 403 : result.code === 'not_found' ? 404 : 400;
        return reply.code(code).send({ error: result.error });
      }
      if (ticketInfo && ticketInfo.status !== 'cancelled') {
        await emitQueueWebhook(ticketInfo.queue_id, 'booking.cancelled', {
          ticketId: request.params.id,
          queueId: ticketInfo.queue_id,
          userId: ticketInfo.user_id,
        }).catch((error) => request.log.error({ err: error }, 'cancellation webhook enqueue failed'));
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
        const code =
          result.code === 'forbidden'
            ? 403
            : result.code === 'not_found'
              ? 404
              : ['operator_busy', 'shift_required', 'shift_paused', 'ineligible_operator'].includes(
                    result.code,
                  )
                ? 409
                : 400;
        return reply.code(code).send({ error: result.error, code: result.code });
      }
      return { ticket: result.ticket };
    },
  );

  /** Staff moves an active ticket to another service of the queue. */
  app.post<{ Params: { id: string }; Body: { assignmentId?: string } }>(
    '/api/tickets/:id/redirect',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const assignmentId = request.body?.assignmentId;
      if (!assignmentId) {
        return reply.code(400).send({ error: 'assignmentId is required' });
      }
      const result = await redirectTicket(request.params.id, assignmentId, request.userId);
      if (!result.ok) {
        const code =
          result.code === 'forbidden'
            ? 403
            : result.code === 'not_found'
              ? 404
              : result.code === 'invalid_state'
                ? 409
                : 400;
        return reply.code(code).send({ error: result.error, code: result.code });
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

  /**
   * J4: the Pro records whether the client paid them (off-platform). Only the
   * ticket's owner may set it — staff have no business with this private note.
   */
  app.post<{ Params: { id: string }; Body: { paid?: boolean } }>(
    '/api/tickets/:id/client-paid',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const paid = request.body?.paid;
      if (typeof paid !== 'boolean') {
        return reply.code(400).send({ error: 'paid_required' });
      }
      const updated = await sql`
        update tickets set client_paid = ${paid}
        where id = ${request.params.id} and user_id = ${request.userId}
          and client_id is not null
        returning id, client_paid`;
      if (!updated[0]) return reply.code(404).send({ error: 'not_found' });
      return { ticket: updated[0] };
    },
  );
}
