import type { FastifyInstance } from 'fastify';
import { sql } from '../db';
import { checkedPage, getPublishedAttendancePage } from '../lib/attendance-page';
import {
  defaultAttendancePage,
  normalizeAttendancePage,
  type AttendancePageDocument,
} from '../shared/attendance-page';

type DraftRow = { draft: AttendancePageDocument; draft_revision: number };
class PageError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const revision = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

export async function attendancePageRoutes(app: FastifyInstance) {
  const base = '/api/attendance/queues/:id/page';
  app.get<{ Params: { id: string } }>(base, async (request, reply) => {
    if (!uuid.test(request.params.id)) return reply.code(404).send({ error: 'not_found' });
    return { page: await getPublishedAttendancePage(request.params.id) };
  });
  app.get<{ Params: { id: string } }>(
    `${base}/draft`,
    { preHandler: app.requireAuth },
    async (request, reply) => {
      if (!uuid.test(request.params.id)) return reply.code(404).send({ error: 'not_found' });
      const [queue] = await sql<
        { default_locale: string }[]
      >`select default_locale from queues where id = ${request.params.id} and owner_id = ${request.userId} and mode = 'attendance'`;
      if (!queue) return reply.code(403).send({ error: 'forbidden' });
      const [page] = await sql<
        DraftRow[]
      >`select draft, draft_revision from attendance_pages where queue_id = ${request.params.id}`;
      const revisions =
        await sql`select id, revision, published_at as "publishedAt" from attendance_page_revisions where queue_id = ${request.params.id} order by revision desc limit 10`;
      const [published] =
        await sql`select revision from attendance_page_publications where queue_id = ${request.params.id}`;
      return {
        document: page
          ? (normalizeAttendancePage(page.draft) ?? page.draft)
          : defaultAttendancePage('workshop', queue.default_locale),
        revision: page?.draft_revision ?? 0,
        publishedRevision: published?.revision ?? null,
        revisions,
      };
    },
  );

  // All writes lock the queue first. Two tabs cannot overwrite a newer draft,
  // publish an unsaved design, or restore another event's revision.
  for (const action of ['draft', 'publish', 'restore'] as const) {
    app.route<{
      Params: { id: string };
      Body: { expectedRevision?: unknown; document?: unknown; revisionId?: unknown };
    }>({
      method: action === 'draft' ? 'PUT' : 'POST',
      url: `${base}/${action}`,
      preHandler: app.requireAuth,
      async handler(request, reply) {
        if (!uuid.test(request.params.id)) return reply.code(404).send({ error: 'not_found' });
        const body = request.body ?? {};
        if (!revision(body.expectedRevision))
          return reply.code(400).send({ error: 'invalid_revision' });
        const expected = body.expectedRevision;
        try {
          return await sql.begin(async (tx) => {
            const [queue] = await tx<
              { default_locale: string }[]
            >`select default_locale from queues where id = ${request.params.id} and owner_id = ${request.userId} and mode = 'attendance' for update`;
            if (!queue) throw new PageError(403, 'forbidden');
            const [page] = await tx<
              DraftRow[]
            >`select draft, draft_revision from attendance_pages where queue_id = ${request.params.id}`;
            if ((page?.draft_revision ?? 0) !== expected) throw new PageError(409, 'page_conflict');
            if (action === 'publish') {
              if (!page) throw new PageError(400, 'save_before_publishing');
              const document = checkedPage(normalizeAttendancePage(page.draft) ?? page.draft);
              if (!document) throw new PageError(400, 'invalid_page');
              const [snapshot] = await tx<{ revision: number; published_at: Date }[]>`
                insert into attendance_page_revisions (queue_id, revision, document, published_by)
                values (${request.params.id}, ${expected}, ${tx.json(JSON.parse(JSON.stringify(document)))}, ${request.userId})
                on conflict (queue_id, revision) do update set queue_id = excluded.queue_id
                returning revision, published_at`;
              await tx`insert into attendance_page_publications (queue_id, revision, document, published_at)
                values (${request.params.id}, ${snapshot.revision}, ${tx.json(JSON.parse(JSON.stringify(document)))}, ${snapshot.published_at})
                on conflict (queue_id) do update set revision = excluded.revision, document = excluded.document, published_at = excluded.published_at`;
              return {
                revision: snapshot.revision,
                publishedAt: snapshot.published_at.toISOString(),
              };
            }
            let value = body.document;
            if (action === 'restore') {
              if (typeof body.revisionId !== 'string' || !uuid.test(body.revisionId))
                throw new PageError(400, 'invalid_revision');
              const [snapshot] = await tx<
                { document: AttendancePageDocument }[]
              >`select document from attendance_page_revisions where id = ${body.revisionId} and queue_id = ${request.params.id}`;
              if (!snapshot) throw new PageError(404, 'not_found');
              value = normalizeAttendancePage(snapshot.document) ?? snapshot.document;
            }
            const document = checkedPage(value);
            if (!document) throw new PageError(400, 'invalid_page');
            await tx`insert into attendance_pages (queue_id, draft, draft_revision) values (${request.params.id}, ${tx.json(JSON.parse(JSON.stringify(document)))}, ${expected + 1})
              on conflict (queue_id) do update set draft = excluded.draft, draft_revision = excluded.draft_revision, updated_at = now()`;
            return { document, revision: expected + 1 };
          });
        } catch (error) {
          if (error instanceof PageError)
            return reply.code(error.status).send({ error: error.message });
          throw error;
        }
      },
    });
  }
}
