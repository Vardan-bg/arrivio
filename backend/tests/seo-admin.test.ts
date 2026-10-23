import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TransactionSql } from 'postgres';

import { sql } from '../src/db';
import {
  auth,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
  fixtureToken,
} from './helpers';

const stamp = Date.now();
const adminEmail = `seo-admin-${stamp}@attndio.test`;
const ownerEmail = `seo-owner-${stamp}@attndio.test`;
const userEmail = `seo-user-${stamp}@attndio.test`;

let app: Awaited<ReturnType<typeof getApp>>;
let adminToken = '';
let ownerToken = '';
let ownerId = '';
let userToken = '';
let orgId = '';
let queueId = '';
const userIds: string[] = [];

async function catalog(token: string, query = '') {
  return app.inject({ method: 'GET', url: `/api/seo/catalog${query}`, headers: auth(token) });
}

async function asOwner<T>(work: (tx: TransactionSql) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`set local role authenticated`;
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: ownerId, role: 'authenticated' })}, true)`;
    return work(tx);
  }) as Promise<T>;
}

beforeAll(async () => {
  app = await getApp();

  const admin = await createUser(adminEmail);
  userIds.push(admin.id);
  await sql`update profiles set is_admin = true where id = ${admin.id}`;
  adminToken = fixtureToken(adminEmail);

  const owner = await createUser(ownerEmail, { isOwner: true });
  userIds.push(owner.id);
  ownerToken = fixtureToken(ownerEmail);
  ownerId = owner.id;
  orgId = await createOrg(ownerToken, 'SEO Org');
  await sql`update organizations set status = 'confirmed' where id = ${orgId}`;
  const queue = await createQueue(orgId, owner.id, { name: 'SEO Queue' });
  queueId = queue.id;
  await sql`update queues set visibility = 'listed' where id = ${queueId}`;

  const user = await createUser(userEmail);
  userIds.push(user.id);
  userToken = fixtureToken(userEmail);
});

afterAll(async () => {
  if (queueId) {
    await sql`delete from queue_assignments where queue_id = ${queueId}`;
    await sql`delete from queues where id = ${queueId}`;
  }
  if (orgId) await sql`delete from organizations where id = ${orgId}`;
  if (userIds.length) await sql`delete from auth.users where id in ${sql(userIds)}`;
  await closeApp();
});

describe('seo admin', () => {
  it('lists attendance only as events and rejects an indexing toggle for its old queue page', async () => {
    const series = await createQueue(orgId, ownerId, { mode: 'attendance', name: 'SEO Series' });
    const occurrenceIds: string[] = [];
    try {
      for (const parentId of [series.id, queueId]) {
        const [event] =
          await sql`insert into attendance_occurrences(queue_id,starts_at,ends_at,timezone)
          values(${parentId},now()+interval '1 day',now()+interval '1 day 1 hour','UTC') returning id`;
        occurrenceIds.push(event.id);
      }
      const queueItems = (await catalog(adminToken, '?pageType=queue')).json().items;
      expect(queueItems.some((item: { id: string }) => item.id === series.id)).toBe(false);
      const eventItems = (await catalog(adminToken, '?pageType=event')).json().items;
      expect(eventItems.some((item: { id: string }) => item.id === occurrenceIds[0])).toBe(true);
      expect(eventItems.some((item: { id: string }) => item.id === occurrenceIds[1])).toBe(false);
      const oldPage = await app.inject({
        method: 'PATCH',
        url: '/api/admin/indexing',
        headers: auth(adminToken),
        payload: { pageType: 'queue', id: series.id, isIndexable: false },
      });
      expect(oldPage.statusCode).toBe(404);
      const oldAudit = await app.inject({
        url: `/api/discoverability/queue/${series.id}?locale=en`,
        headers: auth(adminToken),
      });
      expect(oldAudit.statusCode).toBe(404);
      const eventAudit = await app.inject({
        url: `/api/discoverability/event/${occurrenceIds[0]}?locale=en`,
        headers: auth(adminToken),
      });
      expect(eventAudit.statusCode).toBe(200);
      const ownerAudit = await app.inject({
        url: `/api/discoverability/event/${occurrenceIds[0]}?locale=en`,
        headers: auth(ownerToken),
      });
      expect(ownerAudit.statusCode).toBe(403);
      const invalidEvent = await app.inject({
        url: `/api/attendance/occurrences/${occurrenceIds[1]}?locale=en`,
      });
      expect(invalidEvent.statusCode).toBe(404);
      const eventToggle = await app.inject({
        method: 'PATCH',
        url: '/api/admin/indexing',
        headers: auth(adminToken),
        payload: { pageType: 'event', id: occurrenceIds[0], isIndexable: false },
      });
      expect(eventToggle.statusCode).toBe(200);
    } finally {
      if (occurrenceIds.length)
        await sql`delete from attendance_occurrences where id in ${sql(occurrenceIds)}`;
      await sql`delete from queues where id=${series.id}`;
    }
  });
  it.each(['organization', 'queue'] as const)(
    'does not let the owner toggle %s indexing through the admin API',
    async (pageType) => {
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/admin/indexing',
        headers: auth(ownerToken),
        payload: {
          pageType,
          id: pageType === 'organization' ? orgId : queueId,
          isIndexable: false,
        },
      });
      expect(response.statusCode).toBe(403);
    },
  );

  it.each(['organizations', 'queues'] as const)(
    'blocks direct owner writes to %s indexing in both directions',
    async (table) => {
      const id = table === 'organizations' ? orgId : queueId;
      for (const initial of [true, false]) {
        await sql`update ${sql(table)} set is_indexable=${initial} where id=${id}`;
        await expect(
          asOwner(
            (tx) =>
              tx`update ${tx(table)} set is_indexable=${!initial} where id=${id} returning id`,
          ),
        ).rejects.toMatchObject({ code: '42501' });
        const [after] = await sql`select is_indexable from ${sql(table)} where id=${id}`;
        expect(after.is_indexable).toBe(initial);
      }
      await sql`update ${sql(table)} set is_indexable=true where id=${id}`;
    },
  );

  it('rejects an owner-supplied indexing flag on direct inserts', async () => {
    await expect(
      asOwner(
        (tx) => tx`insert into organizations(owner_id,is_indexable) values(${ownerId},false)`,
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      asOwner(
        (tx) => tx`insert into queues(owner_id,organization_id,mode,status,visibility,is_indexable)
          values(${ownerId},${orgId},'queue','paused','unlisted',false)`,
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('rejects indexing changes on the normal owner organization endpoint', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/api/orgs/${orgId}`,
      headers: auth(ownerToken),
      payload: { is_indexable: false },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: 'field_not_editable',
      fields: ['is_indexable'],
    });
  });

  it('still lets owners edit public details without changing indexing', async () => {
    const result = await asOwner(async (tx) => {
      const orgs = await tx`update organizations set website='https://example.org',is_indexable=true
        where id=${orgId} returning id`;
      const queues = await tx`update queues set visibility='unlisted',is_indexable=true
        where id=${queueId} returning id`;
      return { orgs, queues };
    });
    expect(result.orgs.map((row) => row.id)).toEqual([orgId]);
    expect(result.queues.map((row) => row.id)).toEqual([queueId]);
    await sql`update queues set visibility='listed' where id=${queueId}`;
  });

  it('preserves the indexing default when an owner creates a service', async () => {
    const id = randomUUID();
    await asOwner(
      (tx) => tx`insert into queues(id,owner_id,organization_id,mode,status,visibility)
        values(${id},${ownerId},${orgId},'queue','paused','unlisted')`,
    );
    try {
      const [created] = await sql`select is_indexable from queues where id=${id}`;
      expect(created.is_indexable).toBe(true);
    } finally {
      await sql`delete from queues where id=${id}`;
    }
  });

  it('offers one organization address and refuses indexing the retired catalog copy', async () => {
    const response = await catalog(adminToken, '?pageType=organization&q=SEO%20Org');
    const items = response.json().items.filter((item: { id: string }) => item.id === orgId);
    expect(items).toHaveLength(1);
    expect(items[0].path).toBe(`/org/${orgId}`);
    const enable = await app.inject({
      method: 'PATCH',
      url: '/api/admin/indexing',
      headers: auth(adminToken),
      payload: { pageType: 'static', id: `static:/browse/org/${orgId}`, isIndexable: true },
    });
    expect(enable.statusCode).toBe(400);
    expect(enable.json().error).toBe('retired_page');
  });
  it('rejects non-admins on all endpoints', async () => {
    expect((await catalog(userToken)).statusCode).toBe(403);
    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/admin/indexing',
      headers: auth(userToken),
      payload: { pageType: 'queue', id: queueId, isIndexable: false },
    });
    expect(patch.statusCode).toBe(403);
    const lang = await app.inject({
      method: 'POST',
      url: '/api/admin/languages',
      headers: auth(userToken),
      payload: { code: 'xx', englishName: 'X', nativeName: 'X' },
    });
    expect(lang.statusCode).toBe(403);
  });

  it('lists public pages with pagination and filters', async () => {
    const res = await catalog(adminToken, `?pageType=queue&q=${encodeURIComponent('SEO Queue')}`);
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { pageType: string; id: string }[]; total: number };
    expect(body.total).toBeGreaterThanOrEqual(1);
    expect(body.items.every((i) => i.pageType === 'queue')).toBe(true);
    expect(body.items.some((i) => i.id === queueId)).toBe(true);
  });

  it('toggles a queue indexing flag and reflects it in the catalog', async () => {
    const off = await app.inject({
      method: 'PATCH',
      url: '/api/admin/indexing',
      headers: auth(adminToken),
      payload: { pageType: 'queue', id: queueId, isIndexable: false },
    });
    expect(off.statusCode).toBe(200);

    const res = await catalog(adminToken, `?q=${encodeURIComponent('SEO Queue')}&indexable=false`);
    const body = res.json() as { items: { id: string; isIndexable: boolean }[] };
    expect(body.items.find((i) => i.id === queueId)?.isIndexable).toBe(false);

    await app.inject({
      method: 'PATCH',
      url: '/api/admin/indexing',
      headers: auth(adminToken),
      payload: { pageType: 'queue', id: queueId, isIndexable: true },
    });
  });

  it('adds a language', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/languages',
      headers: auth(adminToken),
      payload: { code: 'eo', englishName: 'Esperanto', nativeName: 'Esperanto', rtl: false },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { language: { code: string } }).language.code).toBe('eo');
    await sql`delete from languages where code = 'eo'`;
  });
});
