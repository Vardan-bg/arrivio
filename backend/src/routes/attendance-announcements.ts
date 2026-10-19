import type { FastifyInstance } from 'fastify';
import type { TransactionSql } from 'postgres';
import { sql } from '../db';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const states = ['going', 'maybe', 'waitlisted'];
type Preview = {
  id: string;
  subject: string;
  message: string;
  source_locale: string;
  audience: string[];
  recipient_ids: string[];
  occurrence_version: number;
  created_at: Date;
  queued_at: Date | null;
  recipient_count: number;
};
type Event = {
  queue_id: string;
  status: string;
  ends_at: Date;
  message_version: number;
  delivery_scope: string;
};
class AnnouncementError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
function active(event: Event) {
  if (event.status !== 'active' || event.ends_at <= new Date())
    throw new AnnouncementError(409, 'event_not_active');
}
async function lockedEvent(tx: TransactionSql, id: string, owner: string): Promise<Event> {
  const owned =
    await tx`select ao.id from attendance_occurrences ao join queues q on q.id = ao.queue_id where ao.id = ${id} and q.owner_id = ${owner}`;
  if (!owned[0]) throw new AnnouncementError(403, 'forbidden');
  await tx`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`;
  const [event] = await tx<
    Event[]
  >`select ao.queue_id, ao.status, ao.ends_at, ao.message_version, ao.delivery_scope
    from attendance_occurrences ao join queues q on q.id = ao.queue_id where ao.id = ${id} and q.owner_id = ${owner} for update of ao`;
  if (!event) throw new AnnouncementError(403, 'forbidden');
  return event;
}
export async function attendanceAnnouncementRoutes(app: FastifyInstance) {
  const base = '/api/attendance/occurrences/:id/announcements';
  app.get<{ Params: { id: string } }>(
    base,
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!uuid.test(request.params.id)) return reply.code(404).send({ error: 'not_found' });
      const owned =
        await sql`select ao.id from attendance_occurrences ao join queues q on q.id = ao.queue_id where ao.id = ${request.params.id} and q.owner_id = ${request.userId}`;
      if (!owned[0]) return reply.code(403).send({ error: 'forbidden' });
      const announcements =
        await sql`select id, subject, audience, recipient_count as "recipientCount", queued_at as "queuedAt"
      from attendance_announcements where occurrence_id = ${request.params.id} and queued_at is not null order by queued_at desc limit 20`;
      return { announcements };
    },
  );
  app.post<{
    Params: { id: string };
    Body: { subject?: unknown; message?: unknown; locale?: unknown; audience?: unknown };
  }>(`${base}/preview`, { preHandler: app.requireAuth }, async (request, reply) => {
    if (!uuid.test(request.params.id)) return reply.code(404).send({ error: 'not_found' });
    const body = request.body ?? {};
    if (
      typeof body.subject !== 'string' ||
      !body.subject.trim() ||
      body.subject.length > 200 ||
      typeof body.message !== 'string' ||
      !body.message.trim() ||
      body.message.length > 4000 ||
      typeof body.locale !== 'string' ||
      !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(body.locale) ||
      body.locale.length > 32 ||
      !Array.isArray(body.audience) ||
      !body.audience.length ||
      body.audience.length > 3 ||
      body.audience.some((state) => !states.includes(state))
    ) {
      return reply.code(400).send({ error: 'invalid_announcement' });
    }
    const subject = body.subject.trim(),
      message = body.message.trim(),
      locale = body.locale;
    const audience = [...new Set(body.audience as string[])].sort();
    try {
      return await sql.begin(async (tx) => {
        const event = await lockedEvent(tx, request.params.id, request.userId);
        active(event);
        const recipients = await tx<
          { id: string }[]
        >`select id from attendance_registrations where occurrence_id = ${request.params.id}
          and rsvp_status = any(${audience}::text[]) order by id limit 5001`;
        if (recipients.length > 5000) throw new AnnouncementError(400, 'audience_too_large');
        const [preview] = await tx<
          { id: string; created_at: Date }[]
        >`insert into attendance_announcements
          (occurrence_id, created_by, subject, message, source_locale, audience, recipient_ids, occurrence_version)
          values (${request.params.id}, ${request.userId}, ${subject}, ${message}, ${locale}, ${audience}, ${recipients.map((r) => r.id)}, ${event.message_version}) returning id, created_at`;
        return {
          preview: {
            id: preview.id,
            subject,
            message,
            locale,
            audience,
            recipientCount: recipients.length,
            expiresAt: new Date(preview.created_at.getTime() + 15 * 60_000).toISOString(),
          },
        };
      });
    } catch (error) {
      if (error instanceof AnnouncementError)
        return reply.code(error.status).send({ error: error.message });
      throw error;
    }
  });
  for (const action of ['send', 'test'] as const) {
    app.post<{ Params: { id: string; announcementId: string } }>(
      `${base}/:announcementId/${action}`,
      { preHandler: app.requireAuth },
      async (request, reply) => {
        if (!uuid.test(request.params.id) || !uuid.test(request.params.announcementId))
          return reply.code(404).send({ error: 'not_found' });
        try {
          return await sql.begin(async (tx) => {
            const event = await lockedEvent(tx, request.params.id, request.userId);
            const [announcement] = await tx<
              Preview[]
            >`select * from attendance_announcements where id = ${request.params.announcementId}
            and occurrence_id = ${request.params.id} and created_by = ${request.userId} for update`;
            if (!announcement) throw new AnnouncementError(404, 'not_found');
            if (action === 'send' && announcement.queued_at)
              return { recipientCount: announcement.recipient_count, duplicate: true };
            active(event);
            if (
              announcement.created_at.getTime() < Date.now() - 15 * 60_000 ||
              announcement.occurrence_version !== event.message_version
            )
              throw new AnnouncementError(409, 'preview_expired');
            if (action === 'test') {
              const [profile] =
                await tx`select email, locale from profiles where id = ${request.userId}`;
              if (!profile?.email) throw new AnnouncementError(400, 'email_required');
              await tx`insert into notifications (user_id, type, channel, dedupe_key, data, attendance_occurrence_id, occurrence_version, registration_version, status, delivery_scope)
              values (${request.userId}, 'attendance_announcement_test', 'email', ${`announcement-test:${announcement.id}`},
                ${tx.json({ type: 'attendance_announcement_test', announcementId: announcement.id, occurrenceId: request.params.id, queueId: event.queue_id })},
                ${request.params.id}, ${event.message_version}, 0, 'scheduled', ${event.delivery_scope}) on conflict (dedupe_key) do nothing`;
              return { queued: true, testRecipient: profile.email };
            }
            const [count] =
              await tx`select count(*)::int as total from attendance_announcements where occurrence_id = ${request.params.id} and queued_at > now() - interval '24 hours'`;
            if (count.total >= 5) throw new AnnouncementError(429, 'announcement_limit');
            const recipients = await tx<
              { id: string }[]
            >`select id from attendance_registrations where occurrence_id = ${request.params.id}
            and id = any(${announcement.recipient_ids}::uuid[]) and rsvp_status = any(${announcement.audience}::text[])`;
            if (recipients.length)
              await tx`select enqueue_attendance_notice(r.id, 'attendance_announcement', now(), ${announcement.id},
            ${tx.json({ announcementId: announcement.id })}) from attendance_registrations r where r.id = any(${recipients.map((r) => r.id)}::uuid[])`;
            await tx`update attendance_announcements set queued_at = now(), recipient_count = ${recipients.length} where id = ${announcement.id}`;
            return { recipientCount: recipients.length, duplicate: false };
          });
        } catch (error) {
          if (error instanceof AnnouncementError)
            return reply.code(error.status).send({ error: error.message });
          throw error;
        }
      },
    );
  }
}
