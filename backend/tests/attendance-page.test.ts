import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { sql } from '../src/db';
import { defaultAttendancePage } from '../src/shared/attendance-page';
import {
  createOccurrence,
  getPublicOccurrence,
  getNextOccurrenceForQueue,
  listPublicQueueOccurrences,
} from '../src/lib/attendance';
import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
} from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };
describe('attendance page publishing', () => {
  let owner: Awaited<ReturnType<typeof createUser>>;
  let stranger: Awaited<ReturnType<typeof createUser>>;
  let queueId: string;
  let otherMode: string;
  beforeAll(async () => {
    owner = await createUser(`page-${randomUUID()}@arrivio.test`, { isOwner: true });
    stranger = await createUser(`page-other-${randomUUID()}@arrivio.test`);
    ids.userIds.push(owner.id, stranger.id);
    const org = await createOrg(owner.token, 'Page studio');
    ids.orgIds.push(org);
    await sql`update organizations set status = 'confirmed' where id = ${org}`;
    queueId = (await createQueue(org, owner.id, { name: 'Workshop', mode: 'attendance' })).id;
    otherMode = (await createQueue(org, owner.id, { name: 'Queue', status: 'paused' })).id;
    ids.queueIds.push(queueId, otherMode);
  });
  beforeEach(async () => {
    await sql`delete from attendance_pages where queue_id = ${queueId}`;
    await sql`delete from attendance_page_revisions where queue_id = ${queueId}`;
  });
  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });
  async function request(
    method: 'GET' | 'PUT' | 'POST',
    action = '',
    payload?: object,
    token: string | null = owner.token,
    queue = queueId,
  ) {
    return (await getApp()).inject({
      method,
      url: `/api/attendance/queues/${queue}/page${action}`,
      headers: token ? auth(token) : {},
      ...(payload ? { payload } : {}),
    });
  }
  const save = (expectedRevision = 0, document = defaultAttendancePage()) =>
    request('PUT', '/draft', { expectedRevision, document });

  it('rejects hiding or deleting FAQ and upgrades saved layouts for read, publish and restore', async () => {
    const document = defaultAttendancePage();
    const old = {
      ...document,
      blocks: document.blocks.filter((block) => block.type !== 'discovery-faq'),
    };
    expect((await save(0, old)).statusCode).toBe(400);
    const hidden = {
      ...document,
      blocks: document.blocks.map((block) =>
        block.type === 'discovery-faq' ? { ...block, hidden: true } : block,
      ),
    };
    expect((await save(0, hidden)).statusCode).toBe(400);
    old.blocks.reverse();
    old.theme.maxWidth = 1200;
    await sql`insert into attendance_pages (queue_id, draft, draft_revision) values (${queueId}, ${sql.json(JSON.parse(JSON.stringify(old)))}, 1)`;
    const upgraded = (await request('GET', '/draft')).json().document;
    expect(upgraded.blocks.slice(0, -1)).toEqual(old.blocks);
    expect(upgraded.blocks.at(-1)).toMatchObject({
      type: 'discovery-faq',
      bindings: { answers: 'event.faq' },
    });
    expect((await request('POST', '/publish', { expectedRevision: 1 })).statusCode).toBe(200);
    expect((await request('GET', '', undefined, null)).json().page.document).toEqual(upgraded);
    const [snapshot] =
      await sql`insert into attendance_page_revisions (queue_id, revision, document, published_by)
      values (${queueId}, 2, ${sql.json(JSON.parse(JSON.stringify(old)))}, ${owner.id}) returning id`;
    const restored = await request('POST', '/restore', {
      expectedRevision: 1,
      revisionId: snapshot.id,
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().document).toEqual(upgraded);
  });

  it('returns current public registration fees on all occurrence reads used by the page and preview', async () => {
    const date = await createOccurrence(queueId, owner.id, {
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      endsAt: new Date(Date.now() + 90_000_000).toISOString(),
      timezone: 'UTC',
    });
    if (!date.ok) throw new Error(date.error);
    await sql`update queues set is_paid = true, ticket_price = 2500, currency = 'AMD' where id = ${queueId}`;
    const reads = await Promise.all([
      getPublicOccurrence(date.occurrence.id),
      getNextOccurrenceForQueue(queueId),
      listPublicQueueOccurrences(queueId),
    ]);
    for (const result of reads) {
      const occurrence = Array.isArray(result)
        ? result.find((item) => item.id === date.occurrence.id)
        : result;
      expect(occurrence).toMatchObject({ isPaid: true, ticketPrice: 2500, currency: 'AMD' });
    }
    await sql`update queues set is_paid = false, ticket_price = null where id = ${queueId}`;
    expect(await getPublicOccurrence(date.occurrence.id)).toMatchObject({
      isPaid: false,
      ticketPrice: null,
    });
  });

  it('keeps unwritten defaults and saved drafts private, and restricts all writes to attendance owners', async () => {
    expect((await request('GET', '/draft')).json().revision).toBe(0);
    expect(await sql`select * from attendance_pages where queue_id = ${queueId}`).toHaveLength(0);
    expect((await request('GET', '/draft', undefined, null)).statusCode).toBe(401);
    expect((await request('GET', '/draft', undefined, stranger.token)).statusCode).toBe(403);
    expect((await request('GET', '/draft', undefined, owner.token, otherMode)).statusCode).toBe(
      403,
    );
    expect((await save()).statusCode).toBe(200);
    expect((await request('GET', '', undefined, null)).json()).toEqual({ page: null });
    for (const action of ['/draft', '/publish', '/restore']) {
      expect(
        (
          await request(
            action === '/draft' ? 'PUT' : 'POST',
            action,
            { expectedRevision: 1, document: defaultAttendancePage(), revisionId: randomUUID() },
            stranger.token,
          )
        ).statusCode,
      ).toBe(403);
    }
  });
  it('serializes concurrent tabs, publishes exactly the saved revision, and keeps publications during edits', async () => {
    const saves = await Promise.all([save(), save()]);
    expect(saves.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await request('POST', '/publish', { expectedRevision: 0 })).statusCode).toBe(409);
    expect((await request('POST', '/publish', { expectedRevision: 1 })).statusCode).toBe(200);
    expect((await request('POST', '/publish', { expectedRevision: 1 })).statusCode).toBe(200);
    expect(
      await sql`select * from attendance_page_revisions where queue_id = ${queueId}`,
    ).toHaveLength(1);
    expect((await save(1, defaultAttendancePage('meetup'))).statusCode).toBe(200);
    const published = (await request('GET', '', undefined, null)).json().page;
    expect(published.revision).toBe(1);
    expect(published.document).toEqual(defaultAttendancePage());
    expect(JSON.stringify(published)).not.toContain('draft');
  });
  it('restores a snapshot as a new private draft and rejects unknown or foreign revisions', async () => {
    await save();
    await request('POST', '/publish', { expectedRevision: 1 });
    const history = (await request('GET', '/draft')).json().revisions;
    await save(1, defaultAttendancePage('class'));
    await request('POST', '/publish', { expectedRevision: 2 });
    const [foreign] =
      await sql`insert into attendance_page_revisions (queue_id, revision, document, published_by)
      values (${otherMode}, 1, ${sql.json(JSON.parse(JSON.stringify(defaultAttendancePage())))}, ${owner.id}) returning id`;
    expect(
      (await request('POST', '/restore', { expectedRevision: 2, revisionId: foreign.id }))
        .statusCode,
    ).toBe(404);
    expect(
      (await request('POST', '/restore', { expectedRevision: 2, revisionId: randomUUID() }))
        .statusCode,
    ).toBe(404);
    const restored = await request('POST', '/restore', {
      expectedRevision: 2,
      revisionId: history[0].id,
    });
    expect(restored.json()).toEqual({ revision: 3, document: defaultAttendancePage() });
    expect((await request('GET', '', undefined, null)).json().page.revision).toBe(2);
    expect((await request('POST', '/publish', { expectedRevision: 3 })).statusCode).toBe(200);
  });
  it('round-trips shared rows, relative widths and the public container cap through publishing', async () => {
    const document = defaultAttendancePage();
    document.theme.maxWidth = 1440;
    document.blocks = document.blocks.map((block, index) => ({
      ...block,
      width: 'shared',
      newLine: index === 0,
      weight: index === 1 ? 3 : 1,
    }));
    expect((await save(0, document)).statusCode).toBe(200);
    expect((await request('GET', '/draft')).json().document).toEqual(document);
    expect((await request('GET', '', undefined, null)).json().page).toBeNull();
    expect((await request('POST', '/publish', { expectedRevision: 1 })).statusCode).toBe(200);
    expect((await request('GET', '', undefined, null)).json().page.document).toEqual(document);
    document.theme.maxWidth = 5000;
    expect((await save(1, document)).statusCode).toBe(400);
    expect((await request('GET', '', undefined, null)).json().page.document.theme.maxWidth).toBe(
      1440,
    );
  });
  it('accepts only bound event fields and rejects constructor-owned text, images and FAQ', async () => {
    const document = defaultAttendancePage();
    document.blocks[1].bindings.title = 'registration.guestEmail';
    expect((await save(0, document)).statusCode).toBe(400);
    for (const type of ['faq', 'information', 'image']) {
      const value = {
        ...defaultAttendancePage(),
        blocks: defaultAttendancePage().blocks.map((block, index) =>
          index === 0 ? { ...block, type } : block,
        ),
      };
      expect(
        (await request('PUT', '/draft', { expectedRevision: 0, document: value })).statusCode,
      ).toBe(400);
    }
    const value = {
      ...defaultAttendancePage(),
      blocks: defaultAttendancePage().blocks.map((block, index) =>
        index === 0 ? { ...block, content: { imageUrl: 'https://tracker.example/a.png' } } : block,
      ),
    };
    expect(
      (await request('PUT', '/draft', { expectedRevision: 0, document: value })).statusCode,
    ).toBe(400);
  });
  it('publishes and restores cover presentation and independent title styles without accepting alternate images or arbitrary styles', async () => {
    const document = defaultAttendancePage();
    document.blocks[0].cover = {
      fit: 'repeat',
      repeat: 'repeat-x',
      tileWidth: 64,
      positionX: 27,
      positionY: 100,
      padding: false,
    };
    document.blocks[2].appearance = { background: false, border: false, padding: false };
    document.blocks[1].titleStyle = { background: false, border: true, padding: false };
    document.blocks[8].registration = { showRemaining: false, showTotal: true };
    expect((await save(0, document)).statusCode).toBe(200);
    expect((await request('POST', '/publish', { expectedRevision: 1 })).statusCode).toBe(200);
    expect((await request('GET', '', undefined, null)).json().page.document).toEqual(document);
    const history = (await request('GET', '/draft')).json().revisions;
    expect((await save(1)).statusCode).toBe(200);
    const restored = await request('POST', '/restore', {
      expectedRevision: 2,
      revisionId: history[0].id,
    });
    expect(restored.json()).toEqual({ revision: 3, document });
    for (const cover of [
      { fit: 'cover', uri: 'https://another-image' },
      { padding: 'false' },
      { positionX: 101 },
    ]) {
      const invalid = {
        ...document,
        blocks: document.blocks.map((block, index) => (index === 0 ? { ...block, cover } : block)),
      };
      expect(
        (await request('PUT', '/draft', { expectedRevision: 3, document: invalid })).statusCode,
      ).toBe(400);
    }
    expect((await request('GET', '/draft')).json()).toMatchObject({ revision: 3, document });
    expect((await request('GET', '', undefined, null)).json().page.document).toEqual(document);
  });
  it('denies direct draft/history reads and publication writes, and hides inactive publications', async () => {
    await save();
    await request('POST', '/publish', { expectedRevision: 1 });
    for (const role of ['anon', 'authenticated']) {
      const result = await sql.begin(async (tx) => {
        await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: stranger.id, role })}, true)`;
        await tx.unsafe(`set local role ${role}`);
        const [privileges] =
          await tx`select has_table_privilege(current_user, 'public.attendance_pages', 'SELECT') as draft,
          has_table_privilege(current_user, 'public.attendance_page_revisions', 'SELECT') as history,
          has_table_privilege(current_user, 'public.attendance_page_publications', 'UPDATE') as write`;
        return {
          privileges,
          rows: await tx`select * from attendance_page_publications where queue_id = ${queueId}`,
        };
      });
      expect(result.privileges).toEqual({ draft: false, history: false, write: false });
      expect(result.rows).toHaveLength(1);
    }
    await sql`update queues set status = 'paused' where id = ${queueId}`;
    expect((await request('GET', '', undefined, null)).json().page).toBeNull();
    await sql`update queues set status = 'active' where id = ${queueId}`;
    await sql`update queues set visibility = 'unlisted' where id = ${queueId}`;
    const unlisted = await sql.begin(async (tx) => {
      await tx`set local role anon`;
      return tx`select queue_id from attendance_page_publications where queue_id = ${queueId}`;
    });
    expect(unlisted).toEqual([]);
    expect((await request('GET', '', undefined, null)).json().page.revision).toBe(1);
    await sql`update queues set visibility = 'listed' where id = ${queueId}`;
  });
  it('reads and restores legacy designs as field-only layouts without changing their stored history', async () => {
    const legacy = {
      ...defaultAttendancePage(),
      schemaVersion: 1,
      blocks: [
        {
          id: 'hero',
          type: 'hero',
          width: 'full',
          size: 'large',
          bindings: { title: 'event.title', image: 'event.cover' },
        },
        ...defaultAttendancePage().blocks.filter(
          (block) => !['title', 'cover'].includes(block.type),
        ),
        {
          id: 'faq',
          type: 'faq',
          content: {
            translations: {
              en: { items: [{ question: 'Retired custom content', answer: 'Not a queue field' }] },
            },
          },
        },
      ],
    };
    const [snapshot] =
      await sql`insert into attendance_page_revisions (queue_id, revision, document, published_by)
      values (${queueId}, 1, ${sql.json(JSON.parse(JSON.stringify(legacy)))}, ${owner.id}) returning id`;
    await sql`insert into attendance_page_publications (queue_id, revision, document, published_at)
      values (${queueId}, 1, ${sql.json(JSON.parse(JSON.stringify(legacy)))}, now())`;
    const published = (await request('GET', '', undefined, null)).json().page;
    expect(published.document.schemaVersion).toBe(2);
    expect(JSON.stringify(published)).not.toContain('Retired custom content');
    const restored = await request('POST', '/restore', {
      expectedRevision: 0,
      revisionId: snapshot.id,
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().document.schemaVersion).toBe(2);
    const [unchanged] =
      await sql`select document from attendance_page_revisions where id = ${snapshot.id}`;
    expect(unchanged.document).toEqual(legacy);
  });
  it('duplicates the published design into a private draft with fresh block ids and no dates', async () => {
    await save();
    await request('POST', '/publish', { expectedRevision: 1 });
    const res = await (
      await getApp()
    ).inject({
      method: 'POST',
      url: `/api/queues/${queueId}/duplicate`,
      headers: auth(owner.token),
    });
    expect(res.statusCode, res.body).toBe(200);
    const cloneId = res.json().queue.id;
    ids.queueIds.push(cloneId);
    const clone = (await request('GET', '/draft', undefined, owner.token, cloneId)).json();
    expect(clone.revision).toBe(1);
    expect(clone.document.blocks.map((b: { type: string }) => b.type)).toEqual(
      defaultAttendancePage().blocks.map((b) => b.type),
    );
    expect(clone.document.blocks[0].id).not.toBe(defaultAttendancePage().blocks[0].id);
    expect((await request('GET', '', undefined, null, cloneId)).json().page).toBeNull();
    expect(
      await sql`select * from attendance_occurrences where queue_id = ${cloneId}`,
    ).toHaveLength(0);
  });
});
