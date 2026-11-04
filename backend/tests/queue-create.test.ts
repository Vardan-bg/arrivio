import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createUser,
  getApp,
  fixtureToken,
} from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('queue creation (translations-only content)', () => {
  let ownerToken = '';
  let ownerId = '';
  let orgId = '';

  beforeAll(async () => {
    const owner = await createUser(`qc-owner-${Date.now()}@attndio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = fixtureToken(owner.email);
    orgId = await createOrg(ownerToken, 'Queue Create Org');
    ids.orgIds.push(orgId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('creates the queue and its source-locale row in one call', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: {
        name: 'New Queue',
        description: 'A description',
        mode: 'queue',
        category: 'other',
        visibility: 'unlisted',
        city: 'Yerevan',
        country: 'Armenia',
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const queue = (res.json() as { queue: { id: string; name: string; description: string } })
      .queue;
    ids.queueIds.push(queue.id);
    expect(queue.name).toBe('New Queue');
    expect(queue.description).toBe('A description');
    expect(res.json().queue.monitor_qr_scanner).toBe(false);

    const [row] = await sql<{ locale: string; name: string; city: string }[]>`
      select locale, name, city from queue_translations where queue_id = ${queue.id}`;
    expect(row.locale).toBe('en');
    expect(row.name).toBe('New Queue');
    expect(row.city).toBe('Yerevan');
  });

  it('persists the opt-in scanner policy and rejects non-boolean values', async () => {
    const app = await getApp();
    const created = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: {
        name: 'Scanner enabled',
        mode: 'attendance',
        visibility: 'unlisted',
        monitor_qr_scanner: true,
      },
    });
    expect(created.statusCode, created.body).toBe(200);
    const queue = created.json().queue;
    ids.queueIds.push(queue.id);
    expect(queue.monitor_qr_scanner).toBe(true);
    const [stored] =
      await sql`select monitor_qr_scanner from queues_with_content where id = ${queue.id}`;
    expect(stored.monitor_qr_scanner).toBe(true);
    for (const invalid of ['true', 1, null]) {
      const rejected = await app.inject({
        method: 'POST',
        url: '/api/queues',
        headers: auth(ownerToken),
        payload: { name: 'Invalid scanner', mode: 'attendance', monitor_qr_scanner: invalid },
      });
      expect(rejected.statusCode).toBe(400);
      expect(rejected.json().error).toBe('invalid_monitor_qr_scanner');
    }
  });

  it.each([true, false])('only assigns the owner when opted in (%s)', async (selected) => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: {
        name: 'Self operator',
        mode: 'queue',
        visibility: 'unlisted',
        add_self_as_operator: selected,
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const queue = res.json().queue;
    ids.queueIds.push(queue.id);
    expect(queue.owner_id).toBe(ownerId);
    const rows = await sql`select * from queue_operators where queue_id = ${queue.id}`;
    expect(rows).toHaveLength(selected ? 1 : 0);
    if (selected) {
      expect(rows[0].operator_id).toBe(ownerId);
      expect(rows[0].status).toBe('active');
      const [profile] = await sql`select is_operator from profiles where id = ${ownerId}`;
      expect(profile.is_operator).toBe(true);
    }
  });

  it.each(['true', 1, null])('rejects invalid self-operator choice %s', async (invalid) => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: { name: 'Invalid', mode: 'queue', add_self_as_operator: invalid },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_add_self_as_operator');
  });

  it('refuses a caller who is not a queue owner', async () => {
    const app = await getApp();
    const plain = await createUser(`qc-plain-${Date.now()}@attndio.test`, {});
    ids.userIds.push(plain.id);
    const token = fixtureToken(plain.email);
    const res = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(token),
      payload: { name: 'Nope', mode: 'queue' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('refuses attaching a queue to an organization the caller does not own', async () => {
    const app = await getApp();
    const other = await createUser(`qc-other-${Date.now()}@attndio.test`, { isOwner: true });
    ids.userIds.push(other.id);
    const otherToken = fixtureToken(other.email);
    const otherOrgId = await createOrg(otherToken, 'Other Org');
    ids.orgIds.push(otherOrgId);

    const res = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: { name: 'Spoof', mode: 'queue', organization_id: otherOrgId, visibility: 'listed' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('rejects an unknown source locale and a missing name', async () => {
    const app = await getApp();
    const badLocale = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: { name: 'X', mode: 'queue', default_locale: 'zz-ZZ' },
    });
    expect(badLocale.statusCode).toBe(400);

    const noName = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: { mode: 'queue' },
    });
    expect(noName.statusCode).toBe(400);
  });

  it('keeps the source row in sync when the default locale is saved', async () => {
    const app = await getApp();
    const created = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: { name: 'Renamed Later', mode: 'queue', visibility: 'unlisted' },
    });
    const queueId = (created.json() as { queue: { id: string } }).queue.id;
    ids.queueIds.push(queueId);

    const put = await app.inject({
      method: 'PUT',
      url: `/api/queues/${queueId}/translations/en`,
      headers: auth(ownerToken),
      payload: { name: 'Renamed Once' },
    });
    expect(put.statusCode).toBe(200);

    const [row] = await sql<{ name: string }[]>`
      select name from queues_with_content where id = ${queueId}`;
    expect(row.name).toBe('Renamed Once');
  });

  it('creates an attendance queue with its whole date schedule in one call', async () => {
    const app = await getApp();
    const first = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const second = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    const endsAt = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000 + 7200000).toISOString();

    const created = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: {
        name: 'Multi-date event',
        mode: 'attendance',
        category: 'other',
        visibility: 'unlisted',
        occurrences: [
          { startsAt: first, endsAt, timezone: 'UTC', capacity: 5 },
          { startsAt: second, endsAt, timezone: 'UTC', capacity: 5 },
        ],
      },
    });
    expect(created.statusCode, created.body).toBe(200);
    const queueId = (created.json() as { queue: { id: string } }).queue.id;
    ids.queueIds.push(queueId);

    const rows = await sql<{ count: number | string }[]>`
      select count(*)::int as count from attendance_occurrences where queue_id = ${queueId}`;
    expect(Number(rows[0].count)).toBe(2);

    // Occurrences only make sense on an attendance queue.
    const wrongMode = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: { name: 'Nope', mode: 'queue', occurrences: [{ startsAt: first, endsAt }] },
    });
    expect(wrongMode.statusCode).toBe(400);

    // A malformed date aborts the whole create; no queue is left behind.
    const badDate = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: {
        name: 'Half-created',
        mode: 'attendance',
        occurrences: [{ startsAt: 'not-a-date', endsAt }],
      },
    });
    expect(badDate.statusCode).toBe(400);
    const leftovers = await sql<{ count: number | string }[]>`
      select count(*)::int as count
      from queue_translations where name = 'Half-created' and updated_by = ${ownerId}`;
    expect(Number(leftovers[0].count)).toBe(0);

    // Scheduling is forward-only on this path too.
    const pastDate = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: {
        name: 'Yesterday event',
        mode: 'attendance',
        occurrences: [{ startsAt: new Date(Date.now() - 86400000).toISOString(), endsAt: first }],
      },
    });
    expect(pastDate.statusCode).toBe(400);
    const pastLeftovers = await sql<{ count: number | string }[]>`
      select count(*)::int as count
      from queue_translations where name = 'Yesterday event' and updated_by = ${ownerId}`;
    expect(Number(pastLeftovers[0].count)).toBe(0);
  });

  it('duplicates a queue with its content and translations, without its dates', async () => {
    const app = await getApp();
    const startsAt = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString();
    const endsAt = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000 + 7200000).toISOString();
    const created = await app.inject({
      method: 'POST',
      url: '/api/queues',
      headers: auth(ownerToken),
      payload: {
        name: 'Poster A',
        description: 'First edition',
        mode: 'attendance',
        category: 'food',
        capacity: 7,
        visibility: 'unlisted',
        occurrences: [{ startsAt, endsAt, timezone: 'UTC' }],
      },
    });
    expect(created.statusCode, created.body).toBe(200);
    const sourceId = (created.json() as { queue: { id: string } }).queue.id;
    ids.queueIds.push(sourceId);
    await sql`update queues set cover_image_url = 'https://example.test/cover.jpg' where id = ${sourceId}`;
    const put = await app.inject({
      method: 'PUT',
      url: `/api/queues/${sourceId}/translations/es`,
      headers: auth(ownerToken),
      payload: { name: 'Cartel A' },
    });
    expect(put.statusCode, put.body).toBe(200);

    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/queues/${sourceId}/duplicate`,
      headers: auth(ownerToken),
    });
    expect(duplicate.statusCode, duplicate.body).toBe(200);
    const clone = (
      duplicate.json() as {
        queue: {
          id: string;
          name: string;
          description: string;
          category: string;
          capacity: number | string;
          cover_image_url: string;
        };
      }
    ).queue;
    ids.queueIds.push(clone.id);
    expect(clone.id).not.toBe(sourceId);
    expect(clone.name).toBe('Poster A');
    expect(clone.description).toBe('First edition');
    expect(clone.category).toBe('food');
    expect(Number(clone.capacity)).toBe(7);
    expect(clone.cover_image_url).toBe('https://example.test/cover.jpg');

    const translations = await sql<{ locale: string; name: string }[]>`
      select locale, name from queue_translations where queue_id = ${clone.id} order by locale`;
    expect(translations.map((row) => row.locale)).toEqual(['en', 'es']);
    expect(translations.find((row) => row.locale === 'es')?.name).toBe('Cartel A');

    // Dates are what the owner changes on the clone: none are copied.
    const cloneOccurrences = await sql<{ count: number | string }[]>`
      select count(*)::int as count from attendance_occurrences where queue_id = ${clone.id}`;
    expect(Number(cloneOccurrences[0].count)).toBe(0);

    const outsider = await createUser(`qc-dupe-${Date.now()}@attndio.test`, {});
    ids.userIds.push(outsider.id);
    const forbidden = await app.inject({
      method: 'POST',
      url: `/api/queues/${sourceId}/duplicate`,
      headers: auth(fixtureToken(outsider.email)),
    });
    expect(forbidden.statusCode).toBe(403);
  });
});
