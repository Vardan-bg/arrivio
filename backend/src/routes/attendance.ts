import type { FastifyInstance, FastifyRequest } from 'fastify';

import { config } from '../config';
import { sql } from '../db';
import {
  cancelOccurrence,
  cancelRegistration,
  checkIn,
  createOccurrence,
  createOccurrences,
  getAttendanceAnalytics,
  getNextOccurrenceForQueue,
  getPublicOccurrence,
  getRegistration,
  getRegistrationForOccurrence,
  getRoster,
  listMyRegistrations,
  listOccurrences,
  listPublicQueueOccurrences,
  listQueueOccurrences,
  markNoShow,
  rsvp,
  undoCheckIn,
  updateOccurrence,
  type OccurrenceScheduleInput,
  type RequestedRsvpStatus,
} from '../lib/attendance';
import { getStaffRole } from '../lib/tickets';
import { sendAttendanceConfirmation } from '../lib/email';
import { normalizeEmailLocale } from '../lib/email-copy';
import { notifyWaitlistPromoted, profileLocale } from '../lib/event-notify';

type OccurrenceBody = {
  startsAt?: string;
  endsAt?: string;
  timezone?: string;
  capacity?: number | null;
  registrationOpenAt?: string | null;
  registrationCloseAt?: string | null;
};

type OccurrenceBatchBody = { occurrences?: OccurrenceScheduleInput[] };

type RsvpBody = {
  rsvpStatus?: RequestedRsvpStatus;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  /** Public page locale for guests (no account → no stored locale). */
  locale?: string;
};

type TokenBody = { manageToken?: string };
/** `locale` localizes queue/org text in the response (source fallback). */
type TokenQuery = { manageToken?: string; locale?: string };
type CheckInBody = {
  qrSecret?: string;
  recoveryCode?: string;
  registrationId?: string;
  operationId?: string;
};

async function optionalUserId(request: FastifyRequest): Promise<string | null> {
  if (!request.headers.authorization) return null;
  try {
    await request.jwtVerify();
    return request.user?.sub ?? null;
  } catch {
    return null;
  }
}

function errorStatus(code: string): number {
  if (code === 'forbidden') return 403;
  if (code === 'not_found') return 404;
  if (code === 'registration_closed') return 410;
  if (code === 'registration_not_open') return 400;
  if (code === 'conflict' || code === 'invalid_state' || code === 'duplicate') return 409;
  return 400;
}

function csvCell(value: string | number | null): string {
  const text = value === null ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

async function profileEmail(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const rows = await sql<
    { email: string | null }[]
  >`select email from profiles where id = ${userId}`;
  return rows[0]?.email ?? null;
}

/** Email locale: the account's stored preference, or the page locale a guest
 *  RSVP'd from (English when neither is known). */
async function confirmLocale(userId: string | null, requested?: string): Promise<string> {
  if (userId) return profileLocale(userId);
  return normalizeEmailLocale(requested);
}

export async function attendanceRoutes(app: FastifyInstance) {
  app.post<{ Params: { queueId: string }; Body: OccurrenceBody }>(
    '/api/attendance/queues/:queueId/occurrences',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const body = request.body ?? {};
      if (!body.startsAt || !body.endsAt)
        return reply.code(400).send({ error: 'startsAt and endsAt are required' });
      const result = await createOccurrence(request.params.queueId, request.userId, {
        startsAt: body.startsAt,
        endsAt: body.endsAt,
        timezone: body.timezone,
        capacity: body.capacity,
        registrationOpenAt: body.registrationOpenAt,
        registrationCloseAt: body.registrationCloseAt,
      });
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.post<{
    Params: { queueId: string };
    Body: OccurrenceBatchBody;
    Querystring: { locale?: string };
  }>(
    '/api/attendance/queues/:queueId/occurrences/bulk',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const body = request.body ?? {};
      if (!Array.isArray(body.occurrences)) {
        return reply.code(400).send({ error: 'occurrences_required' });
      }
      const result = await createOccurrences(
        request.params.queueId,
        request.userId,
        body.occurrences,
        request.query.locale,
      );
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.get<{ Params: { queueId: string }; Querystring: { locale?: string } }>(
    '/api/attendance/queues/:queueId/occurrences',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await listQueueOccurrences(
        request.params.queueId,
        request.userId,
        request.query.locale,
      );
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/attendance/occurrences/:id/cancel',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await cancelOccurrence(request.params.id, request.userId);
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.patch<{ Params: { id: string }; Body: OccurrenceScheduleInput }>(
    '/api/attendance/occurrences/:id',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await updateOccurrence(request.params.id, request.userId, request.body ?? {});
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.get<{ Params: { id: string }; Querystring: { locale?: string } }>(
    '/api/attendance/occurrences/:id',
    async (request, reply) => {
      const occurrence = await getPublicOccurrence(request.params.id, request.query.locale);
      if (!occurrence) return reply.code(404).send({ error: 'Occurrence not found' });
      return { occurrence };
    },
  );

  app.get<{ Params: { queueId: string }; Querystring: { locale?: string } }>(
    '/api/attendance/queues/:queueId/occurrences/next',
    async (request, reply) => {
      const occurrence = await getNextOccurrenceForQueue(
        request.params.queueId,
        request.query.locale,
      );
      if (!occurrence) return reply.code(404).send({ error: 'Occurrence not found' });
      return { occurrence };
    },
  );

  /** Public date list for a queue's attendance page (upcoming + history). */
  app.get<{ Params: { queueId: string }; Querystring: { locale?: string } }>(
    '/api/attendance/queues/:queueId/occurrences/public',
    async (request) => {
      const occurrences = await listPublicQueueOccurrences(
        request.params.queueId,
        request.query.locale,
      );
      return { occurrences };
    },
  );

  app.get<{
    Querystring: {
      category?: string;
      city?: string;
      from?: string;
      to?: string;
      limit?: string;
      sort?: string;
      period?: string;
      offset?: string;
      locale?: string;
    };
  }>('/api/attendance/occurrences', async (request, reply) => {
    const { category, city, from, to, limit, sort, locale, period, offset } = request.query;
    if (period && period !== 'upcoming' && period !== 'past') {
      return reply.code(400).send({ error: 'Invalid period' });
    }
    const parsedOffset = offset === undefined ? 0 : Number(offset);
    if (!Number.isSafeInteger(parsedOffset) || parsedOffset < 0) {
      return reply.code(400).send({ error: 'Invalid offset' });
    }
    if (from && !Number.isFinite(new Date(from).getTime())) {
      return reply.code(400).send({ error: 'Invalid from' });
    }
    if (to && !Number.isFinite(new Date(to).getTime())) {
      return reply.code(400).send({ error: 'Invalid to' });
    }
    if (sort && sort !== 'soon' && sort !== 'popular') {
      return reply.code(400).send({ error: 'Invalid sort' });
    }
    const parsedLimit = limit ? Number(limit) : undefined;
    if (parsedLimit !== undefined && (!Number.isInteger(parsedLimit) || parsedLimit <= 0)) {
      return reply.code(400).send({ error: 'Invalid limit' });
    }
    const occurrences = await listOccurrences({
      period: period === 'past' ? 'past' : 'upcoming',
      offset: parsedOffset,
      category,
      city,
      from,
      to,
      limit: parsedLimit,
      sort: sort === 'popular' ? 'popular' : 'soon',
      locale,
    });
    return { occurrences };
  });

  app.get<{ Params: { id: string }; Querystring: TokenQuery }>(
    '/api/attendance/registrations/:id',
    async (request, reply) => {
      const userId = await optionalUserId(request);
      const result = await getRegistration(
        request.params.id,
        userId,
        request.query.manageToken,
        request.query.locale,
      );
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.get<{ Params: { id: string }; Querystring: { locale?: string } }>(
    '/api/attendance/occurrences/:id/my-registration',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await getRegistrationForOccurrence(
        request.params.id,
        request.userId,
        request.query.locale,
      );
      if (!result) return { registration: null };
      if (!result.ok) {
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      }
      return result;
    },
  );

  app.get<{ Querystring: { locale?: string } }>(
    '/api/attendance/my-registrations',
    { preHandler: app.requireAuth },
    async (request) => {
      const registrations = await listMyRegistrations(request.userId, request.query.locale);
      return { registrations };
    },
  );

  app.post<{ Params: { id: string }; Body: RsvpBody }>(
    '/api/attendance/occurrences/:id/rsvp',
    async (request, reply) => {
      const userId = await optionalUserId(request);
      const body = request.body ?? {};
      const result = await rsvp(request.params.id, {
        userId,
        rsvpStatus: body.rsvpStatus,
        firstName: body.firstName,
        lastName: body.lastName,
        email: body.email,
        phone: body.phone,
      });
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      void sendAttendanceConfirmation({
        to: result.payload.registration.guestEmail ?? (await profileEmail(userId)),
        locale: await confirmLocale(userId, body.locale),
        eventName: result.occurrence.queueName,
        organizationName: result.occurrence.organizationName,
        startsAt: result.occurrence.startsAt,
        endsAt: result.occurrence.endsAt,
        timezone: result.occurrence.timezone,
        location: [result.occurrence.address, result.occurrence.city, result.occurrence.country]
          .filter(Boolean)
          .join(', '),
        recoveryCode: result.payload.recoveryCode,
        eventUrl: `${config.appWebUrl}/attendance/${result.occurrence.id}?registrationId=${result.payload.registration.id}${result.payload.manageToken ? `&manageToken=${encodeURIComponent(result.payload.manageToken)}` : ''}`,
      }).catch(() => {});
      return { occurrence: result.occurrence, ...result.payload };
    },
  );

  app.post<{ Params: { id: string }; Body: TokenBody; Querystring: TokenQuery }>(
    '/api/attendance/registrations/:id/cancel',
    async (request, reply) => {
      const userId = await optionalUserId(request);
      const manageToken = request.body?.manageToken ?? request.query.manageToken;
      const result = await cancelRegistration(request.params.id, userId, manageToken);
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      // A cancellation frees the slot: the FIFO waitlist head just became
      // 'going' and is not watching the app — tell them (push or email).
      // Awaited (best-effort inside): the organizer's cancel response must
      // only return once the promotion notice is durable.
      if (result.promoted) {
        const occurrence = await getPublicOccurrence(result.registration.occurrenceId);
        if (occurrence) {
          await notifyWaitlistPromoted(occurrence, result.promoted);
        }
      }
      return result;
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/attendance/occurrences/:id/roster',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await getRoster(request.params.id, request.userId);
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.post<{ Params: { id: string }; Body: RsvpBody }>(
    '/api/attendance/occurrences/:id/manual-registration',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const occurrence = await getPublicOccurrence(request.params.id);
      if (!occurrence) return reply.code(404).send({ error: 'Occurrence not found' });
      if (!(await getStaffRole(occurrence.queueId, request.userId))) {
        return reply.code(403).send({ error: 'Only queue staff can add registrations' });
      }
      const body = request.body ?? {};
      const result = await rsvp(
        request.params.id,
        {
          userId: null,
          rsvpStatus: body.rsvpStatus ?? 'going',
          firstName: body.firstName,
          lastName: body.lastName,
          email: body.email,
          phone: body.phone,
        },
        { allowAfterStart: true },
      );
      if (!result.ok) {
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      }
      void sendAttendanceConfirmation({
        to: result.payload.registration.guestEmail,
        locale: body.locale,
        eventName: result.occurrence.queueName,
        organizationName: result.occurrence.organizationName,
        startsAt: result.occurrence.startsAt,
        endsAt: result.occurrence.endsAt,
        timezone: result.occurrence.timezone,
        location: [result.occurrence.address, result.occurrence.city, result.occurrence.country]
          .filter(Boolean)
          .join(', '),
        recoveryCode: result.payload.recoveryCode,
        eventUrl: `${config.appWebUrl}/attendance/${result.occurrence.id}?registrationId=${result.payload.registration.id}${result.payload.manageToken ? `&manageToken=${encodeURIComponent(result.payload.manageToken)}` : ''}`,
      }).catch(() => {});
      return { occurrence: result.occurrence, ...result.payload };
    },
  );

  app.post<{ Params: { id: string }; Body: CheckInBody }>(
    '/api/attendance/occurrences/:id/check-in',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await checkIn(request.params.id, request.userId, request.body ?? {});
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.post<{ Params: { id: string }; Body: { reason?: string } }>(
    '/api/attendance/registrations/:id/undo-check-in',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await undoCheckIn(request.params.id, request.userId, request.body?.reason);
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/attendance/registrations/:id/no-show',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await markNoShow(request.params.id, request.userId);
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/attendance/occurrences/:id/analytics',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await getAttendanceAnalytics(request.params.id, request.userId);
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/attendance/occurrences/:id/export',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await getRoster(request.params.id, request.userId);
      if (!result.ok) {
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      }
      const lines = [
        ['name', 'email', 'phone', 'rsvp_status', 'attendance_status', 'checked_in_at'].join(','),
        ...result.registrations.map((entry) =>
          [
            entry.guestName ??
              ([entry.firstName, entry.lastName].filter(Boolean).join(' ') || null),
            entry.guestEmail,
            entry.guestPhone,
            entry.rsvpStatus,
            entry.attendanceStatus,
            entry.checkedInAt,
          ]
            .map(csvCell)
            .join(','),
        ),
      ];
      return {
        filename: `${result.occurrence.queueName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-roster.csv`,
        csv: lines.join('\n'),
      };
    },
  );
}
