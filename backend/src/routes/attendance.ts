import type { FastifyInstance, FastifyRequest } from 'fastify';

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
import { getPublishedAttendancePage } from '../lib/attendance-page';
import { consumeRateLimit, sendRateLimited } from '../lib/rate-limit';
import {
  commitAttendanceImport,
  listImportBatches,
  previewAttendanceImport,
  sendImportInvitations,
  type ImportRequest,
} from '../lib/attendance-import-service';
import {
  getNextOccurrenceAfter,
  getOccurrenceFeedback,
  getRegistrationFeedback,
  inviteOptedInGuestsToNextEvent,
  submitRegistrationFeedback,
} from '../lib/attendance-feedback';
import { ATTENDANCE_FEATURES, queueFeatureEnabled } from '../lib/attendance-entitlements';
import { getAttendanceFunnel, recordAttendanceFunnelStep } from '../lib/attendance-funnel';
import {
  emitOccurrenceWebhook,
  emitQueueWebhook,
  type WebhookEventType,
} from '../lib/webhooks';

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
type ImportBody = {
  csvText?: string;
  sourceName?: string;
  mapping?: Record<string, string> | null;
  duplicatePolicy?: string;
  defaultRsvpStatus?: string;
};
type FeedbackBody = {
  manageToken?: string;
  rating?: number;
  comment?: string | null;
  optInFuture?: boolean;
};
type FunnelBody = {
  step?: string;
  sessionKey?: string;
  source?: string;
  locale?: string;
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

function importErrorStatus(code: string): number {
  if (code === 'not_found') return 404;
  if (code === 'forbidden') return 403;
  if (code === 'closed') return 409;
  if (code === 'too_many_rows') return 413;
  if (code === 'mapping') return 422;
  return 400;
}

function feedbackErrorStatus(code: string): number {
  if (code === 'not_found') return 404;
  if (code === 'forbidden' || code === 'premium_required') return 403;
  if (code === 'not_eligible' || code === 'no_next_event') return 409;
  return 400;
}

function csvCell(value: string | number | null): string {
  const text = value === null ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export async function attendanceRoutes(app: FastifyInstance) {
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  async function emitWebhook(
    ownerById: { queueId?: string; occurrenceId?: string },
    type: WebhookEventType,
    data: Record<string, unknown>,
  ) {
    try {
      if (ownerById.queueId) await emitQueueWebhook(ownerById.queueId, type, data);
      else if (ownerById.occurrenceId) await emitOccurrenceWebhook(ownerById.occurrenceId, type, data);
    } catch (error) {
      app.log.error({ err: error, type }, 'webhook enqueue failed');
    }
  }
  async function ownerOccurrence(id: string, userId: string) {
    if (!uuidPattern.test(id)) return null;
    const [row] = await sql<{ owner_id: string; reminder_offsets_minutes: number[] }[]>`
      select q.owner_id, ao.reminder_offsets_minutes from attendance_occurrences ao
      join queues q on q.id = ao.queue_id where ao.id = ${id}`;
    return row?.owner_id === userId ? row : null;
  }

  app.get<{ Params: { id: string } }>(
    '/api/attendance/occurrences/:id/messages',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const occurrence = await ownerOccurrence(request.params.id, request.userId);
      if (!occurrence)
        return reply.code(403).send({ error: 'Only the event owner can manage messages' });
      const deliveries = await sql`
        select n.id, n.attendance_registration_id as "registrationId", n.type, n.status,
          n.attempts, n.sent_error as reason, n.scheduled_at as "scheduledAt",
          n.next_attempt_at as "nextAttemptAt", n.sent_at as "sentAt"
          , coalesce(r.guest_name, nullif(concat_ws(' ', p.first_name, p.last_name), '')) as "recipientName"
          , coalesce(r.guest_email, p.email) as "recipientEmail"
        from notifications n left join attendance_registrations r on r.id = n.attendance_registration_id
        left join profiles p on p.id = coalesce(r.user_id, n.user_id) where attendance_occurrence_id = ${request.params.id}
        order by n.scheduled_at desc, n.id limit 100`;
      return { offsetsMinutes: occurrence.reminder_offsets_minutes, deliveries };
    },
  );
  app.patch<{ Params: { id: string }; Body: { offsetsMinutes?: unknown } }>(
    '/api/attendance/occurrences/:id/reminders',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!(await ownerOccurrence(request.params.id, request.userId)))
        return reply.code(403).send({ error: 'Only the event owner can manage reminders' });
      const raw = request.body?.offsetsMinutes;
      if (
        !Array.isArray(raw) ||
        raw.length > 4 ||
        raw.some((v) => !Number.isInteger(v) || v <= 0 || v > 43200)
      ) {
        return reply
          .code(400)
          .send({ error: 'Choose up to four reminder offsets between 1 and 43200 minutes' });
      }
      const offsets = [...new Set(raw as number[])].sort((a, b) => b - a);
      const updated =
        await sql`update attendance_occurrences ao set reminder_offsets_minutes = ${offsets}
        from queues q where ao.id = ${request.params.id} and ao.starts_at > now() and ao.status = 'active'
          and ao.queue_id = q.id and q.owner_id = ${request.userId} returning ao.id`;
      if (!updated[0])
        return reply.code(409).send({ error: 'Only upcoming active events can change reminders' });
      return { offsetsMinutes: offsets };
    },
  );
  app.post<{ Params: { id: string } }>(
    '/api/attendance/deliveries/:id/retry',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!uuidPattern.test(request.params.id))
        return reply.code(404).send({ error: 'Delivery not found' });
      const [job] = await sql<{ id: string; owner_id: string }[]>`
        select n.id, q.owner_id from notifications n
        join attendance_occurrences ao on ao.id = n.attendance_occurrence_id
        join queues q on q.id = ao.queue_id where n.id = ${request.params.id}`;
      if (!job || job.owner_id !== request.userId)
        return reply.code(403).send({ error: 'Only the event owner can retry messages' });
      const updated =
        await sql`update notifications set status = 'scheduled', next_attempt_at = now(), attempts = 0,
        claim_token = null, claimed_at = null where id = ${job.id} and status in ('failed','suppressed')
        and (delivery_started_at is null or delivery_started_at > now() - interval '23 hours')
        and exists (select 1 from attendance_occurrences ao join queues q on q.id = ao.queue_id
          where ao.id = notifications.attendance_occurrence_id and q.owner_id = ${request.userId}) returning id`;
      if (!updated[0])
        return reply.code(409).send({ error: 'This message cannot be retried safely' });
      return { ok: true };
    },
  );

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
      return {
        occurrence: { ...occurrence, page: await getPublishedAttendancePage(occurrence.queueId) },
      };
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
      includeEditorial?: string;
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
      includeEditorial: request.query.includeEditorial === 'true',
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
      const ipLimit = consumeRateLimit(`rsvp:ip:${request.ip}`, 120, 60 * 60_000);
      if (!ipLimit.ok) return sendRateLimited(reply, ipLimit.retryAfter);
      const userId = await optionalUserId(request);
      const body = request.body ?? {};
      // Guests have no account, so the email address is the identity key.
      // Signed-in users are keyed by account id instead of a shared NAT IP.
      const identity = userId
        ? `user:${userId}`
        : body.email?.trim()
          ? `email:${body.email.trim().toLowerCase()}`
          : '';
      if (identity) {
        const identityLimit = consumeRateLimit(`rsvp:${identity}`, 10, 60 * 60_000);
        if (!identityLimit.ok) return sendRateLimited(reply, identityLimit.retryAfter);
      }
      const result = await rsvp(request.params.id, {
        userId,
        rsvpStatus: body.rsvpStatus,
        firstName: body.firstName,
        lastName: body.lastName,
        email: body.email,
        phone: body.phone,
        locale: body.locale,
      });
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      await emitWebhook({ queueId: result.occurrence.queueId }, 'attendance.registered', {
        registrationId: result.payload.registration.id,
        name: result.payload.registration.guestName,
        email: result.payload.registration.guestEmail,
        phone: result.payload.registration.guestPhone,
        rsvpStatus: result.payload.registration.rsvpStatus,
        userId: result.payload.registration.userId,
        source: 'public',
        queueId: result.occurrence.queueId,
        occurrenceId: result.occurrence.id,
      });
      return { occurrence: result.occurrence, ...result.payload };
    },
  );

  app.post<{ Params: { id: string }; Body: TokenBody; Querystring: TokenQuery }>(
    '/api/attendance/registrations/:id/cancel',
    async (request, reply) => {
      const ipLimit = consumeRateLimit(`attendance-cancel:ip:${request.ip}`, 60, 60 * 60_000);
      if (!ipLimit.ok) return sendRateLimited(reply, ipLimit.retryAfter);
      const userId = await optionalUserId(request);
      const manageToken = request.body?.manageToken ?? request.query.manageToken;
      const result = await cancelRegistration(request.params.id, userId, manageToken);
      if (!result.ok)
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      if (result.promoted) {
        await emitWebhook(
          { occurrenceId: result.promoted.occurrenceId },
          'waitlist.slot_filled',
          {
            registrationId: result.promoted.id,
            name: result.promoted.guestName,
            email: result.promoted.guestEmail,
            previousRsvpStatus: 'waitlisted',
            rsvpStatus: result.promoted.rsvpStatus,
          },
        );
      }
      // Promotion delivery is committed by the registration trigger.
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
          locale: body.locale,
        },
        { allowAfterStart: true },
      );
      if (!result.ok) {
        return reply
          .code(errorStatus(result.code))
          .send({ error: result.error, code: result.code });
      }
      await emitWebhook({ queueId: result.occurrence.queueId }, 'attendance.registered', {
        registrationId: result.payload.registration.id,
        name: result.payload.registration.guestName,
        email: result.payload.registration.guestEmail,
        phone: result.payload.registration.guestPhone,
        rsvpStatus: result.payload.registration.rsvpStatus,
        userId: result.payload.registration.userId,
        source: 'manual',
        queueId: result.occurrence.queueId,
        occurrenceId: result.occurrence.id,
      });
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
      if (!result.duplicate) {
        await emitWebhook({ occurrenceId: request.params.id }, 'attendance.checked_in', {
          registrationId: result.registration.id,
          name: result.registration.guestName,
          email: result.registration.guestEmail,
          checkedInAt: result.registration.checkedInAt,
          operationId: result.operationId,
          method: request.body?.qrSecret
            ? 'qr'
            : request.body?.recoveryCode
              ? 'recovery_code'
              : 'manual',
        });
      }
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

  app.post<{ Params: { id: string }; Body: FunnelBody }>(
    '/api/attendance/occurrences/:id/funnel',
    async (request, reply) => {
      const limit = consumeRateLimit(`attendance-funnel:ip:${request.ip}`, 240, 60 * 60_000);
      if (!limit.ok) return sendRateLimited(reply, limit.retryAfter);
      const userId = await optionalUserId(request);
      const body = request.body ?? {};
      const result = await recordAttendanceFunnelStep(
        request.params.id,
        {
          step: body.step,
          sessionKey: body.sessionKey,
          source: body.source,
          locale: body.locale,
        },
        userId !== null,
      );
      if (!result.ok) {
        return reply
          .code(
            result.code === 'not_found'
              ? 404
              : result.code === 'forbidden' || result.code === 'premium_required'
                ? 403
                : 400,
          )
          .send({ error: result.error, code: result.code });
      }
      return result;
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/attendance/occurrences/:id/embed',
    async (request, reply) => {
      const occurrence = await getPublicOccurrence(request.params.id);
      if (!occurrence) {
        return reply.code(404).send({ error: 'Occurrence not found.', code: 'not_found' });
      }
      return {
        enabled: await queueFeatureEnabled(
          occurrence.queueId,
          ATTENDANCE_FEATURES.embed,
        ),
      };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/attendance/occurrences/:id/funnel',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await getAttendanceFunnel(request.params.id, request.userId);
      if (!result.ok) {
        return reply
          .code(feedbackErrorStatus(result.code))
          .send({ error: result.error, code: result.code });
      }
      return result;
    },
  );

  app.get<{ Params: { id: string }; Querystring: TokenQuery }>(
    '/api/attendance/registrations/:id/feedback',
    async (request, reply) => {
      const userId = await optionalUserId(request);
      const result = await getRegistrationFeedback(
        request.params.id,
        userId,
        request.query.manageToken,
        request.query.locale,
      );
      if (!result.ok)
        return reply
          .code(feedbackErrorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.post<{ Params: { id: string }; Body: FeedbackBody }>(
    '/api/attendance/registrations/:id/feedback',
    async (request, reply) => {
      const limit = consumeRateLimit(`attendance-feedback:ip:${request.ip}`, 60, 60 * 60_000);
      if (!limit.ok) return sendRateLimited(reply, limit.retryAfter);
      const userId = await optionalUserId(request);
      const body = request.body ?? {};
      const result = await submitRegistrationFeedback(
        request.params.id,
        userId,
        body.manageToken,
        {
          rating: typeof body.rating === 'number' ? body.rating : Number.NaN,
          comment: typeof body.comment === 'string' ? body.comment : null,
          optInFuture: body.optInFuture === true,
        },
      );
      if (!result.ok)
        return reply
          .code(feedbackErrorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.get<{ Params: { id: string }; Querystring: { locale?: string } }>(
    '/api/attendance/occurrences/:id/next',
    async (request) => ({
      occurrence: await getNextOccurrenceAfter(request.params.id, request.query.locale),
    }),
  );

  app.get<{ Params: { id: string } }>(
    '/api/attendance/occurrences/:id/feedback',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await getOccurrenceFeedback(request.params.id, request.userId);
      if (!result.ok)
        return reply
          .code(feedbackErrorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/attendance/occurrences/:id/next-event-invitations',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const limit = consumeRateLimit(
        `attendance-next-event-invite:user:${request.userId}`,
        5,
        60 * 60_000,
      );
      if (!limit.ok) return sendRateLimited(reply, limit.retryAfter);
      const result = await inviteOptedInGuestsToNextEvent(
        request.params.id,
        request.userId,
      );
      if (!result.ok)
        return reply
          .code(feedbackErrorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  function importRequest(body: ImportBody | undefined): ImportRequest | null {
    if (!body || typeof body.csvText !== 'string') return null;
    return {
      csvText: body.csvText,
      sourceName: typeof body.sourceName === 'string' ? body.sourceName : undefined,
      mapping:
        body.mapping && typeof body.mapping === 'object'
          ? (body.mapping as ImportRequest['mapping'])
          : null,
      duplicatePolicy: typeof body.duplicatePolicy === 'string' ? body.duplicatePolicy : undefined,
      defaultRsvpStatus:
        typeof body.defaultRsvpStatus === 'string' ? body.defaultRsvpStatus : undefined,
    };
  }

  app.get<{ Params: { id: string } }>(
    '/api/attendance/occurrences/:id/imports',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const result = await listImportBatches(request.params.id, request.userId);
      if (!result.ok)
        return reply
          .code(importErrorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.post<{ Params: { id: string }; Body: ImportBody }>(
    '/api/attendance/occurrences/:id/imports/preview',
    { preHandler: app.requireAuth, bodyLimit: 2 * 1024 * 1024 },
    async (request, reply) => {
      const input = importRequest(request.body);
      if (!input) return reply.code(400).send({ error: 'A CSV body is required.' });
      const result = await previewAttendanceImport(request.params.id, request.userId, input);
      if (!result.ok)
        return reply
          .code(importErrorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.post<{ Params: { id: string }; Body: ImportBody }>(
    '/api/attendance/occurrences/:id/imports',
    { preHandler: app.requireAuth, bodyLimit: 2 * 1024 * 1024 },
    async (request, reply) => {
      const input = importRequest(request.body);
      if (!input) return reply.code(400).send({ error: 'A CSV body is required.' });
      const result = await commitAttendanceImport(request.params.id, request.userId, input);
      if (!result.ok)
        return reply
          .code(importErrorStatus(result.code))
          .send({ error: result.error, code: result.code });
      return result;
    },
  );

  app.post<{ Params: { batchId: string } }>(
    '/api/attendance/imports/:batchId/invitations',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const limit = consumeRateLimit(
        `attendance-import-invite:user:${request.userId}`,
        5,
        60 * 60_000,
      );
      if (!limit.ok) return sendRateLimited(reply, limit.retryAfter);
      const result = await sendImportInvitations(request.params.batchId, request.userId);
      if (!result.ok)
        return reply
          .code(importErrorStatus(result.code))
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
