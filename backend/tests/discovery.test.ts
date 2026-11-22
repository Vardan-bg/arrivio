import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import { config } from '../src/config';
import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  getApp,
  fixtureToken,
} from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

async function freshUser(
  prefix: string,
  isOwner = false,
): Promise<{ id: string; token: string; email: string }> {
  const email = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@attndio.test`;
  const user = await createUser(email, { isOwner });
  ids.userIds.push(user.id);
  return { id: user.id, token: fixtureToken(email), email };
}

async function createOccurrence(
  token: string,
  queueId: string,
  startsAt: Date,
  endsAt: Date,
): Promise<string> {
  const app = await getApp();
  const res = await app.inject({
    method: 'POST',
    url: `/api/attendance/queues/${queueId}/occurrences`,
    headers: auth(token),
    payload: { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
  });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { occurrence: { id: string } }).occurrence.id;
}

async function feed(query = ''): Promise<{ occurrences: Array<Record<string, unknown>> }> {
  const app = await getApp();
  const res = await app.inject({ method: 'GET', url: `/api/attendance/occurrences${query}` });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { occurrences: Array<Record<string, unknown>> };
}

describe('attendance discovery feed', () => {
  let owner: { id: string; token: string; email: string };
  let attendee: { id: string; token: string; email: string };
  let outsider: { id: string; token: string; email: string };
  let queueId = '';
  let occurrenceId = '';
  let hiddenOccurrenceId = '';
  let pastOccurrenceId = '';
  let draftOccurrenceId = '';
  let pausedOccurrenceId = '';
  let orglessOccurrenceId = '';
  const startsAt = new Date(Date.now() + 24 * 3600_000);
  const endsAt = new Date(startsAt.getTime() + 2 * 3600_000);

  beforeAll(async () => {
    await getApp();
    owner = await freshUser('discovery-owner', true);
    attendee = await freshUser('discovery-user');
    outsider = await freshUser('discovery-outsider');

    const orgId = await createOrg(owner.token, `discovery-org-${Date.now()}`);
    ids.orgIds.push(orgId);
    await sql`update organizations set status = 'confirmed' where id = ${orgId}`;

    queueId = (await createQueue(orgId, owner.id, { mode: 'attendance', name: 'discovery-event' }))
      .id;
    ids.queueIds.push(queueId);
    await sql`update queues set visibility = 'listed', category = 'community'
              where id = ${queueId}`;
    await sql`update queue_translations set city = 'Yerevan', country_code = 'AM'
              where queue_id = ${queueId} and locale = 'en'`;
    // Non-source locale rows: the feed must render them when asked (locale param).
    await sql`insert into queue_translations (queue_id, locale, name)
              values (${queueId}, 'ru', 'День открытых дверей')`;
    await sql`insert into organization_translations (organization_id, locale, name)
              values (${orgId}, 'ru', 'Академия будущего')`;
    occurrenceId = await createOccurrence(owner.token, queueId, startsAt, endsAt);

    // Unlisted queue with an upcoming occurrence — must stay out of the feed.
    const hiddenQueueId = (
      await createQueue(orgId, owner.id, { mode: 'attendance', name: 'hidden-event' })
    ).id;
    ids.queueIds.push(hiddenQueueId);
    await sql`update queues set visibility = 'unlisted', category = 'community'
              where id = ${hiddenQueueId}`;
    await sql`update queue_translations set city = 'Yerevan'
              where queue_id = ${hiddenQueueId} and locale = 'en'`;
    hiddenOccurrenceId = await createOccurrence(owner.token, hiddenQueueId, startsAt, endsAt);

    // Already-finished occurrence on the listed queue — must stay out. A past
    // date can only exist because time passed (scheduling is forward-only), so
    // it is seeded directly.
    const [pastRow] = await sql<{ id: string }[]>`
      insert into attendance_occurrences (queue_id, starts_at, ends_at, timezone)
      values (${queueId}, ${new Date(Date.now() - 3 * 3600_000).toISOString()},
              ${new Date(Date.now() - 3600_000).toISOString()}, 'UTC')
      returning id`;
    pastOccurrenceId = pastRow.id;

    // Second owner whose organization is still a draft — must stay out.
    const draftOwner = await freshUser('discovery-draft-owner', true);
    const draftOrgId = await createOrg(draftOwner.token, `discovery-draft-org-${Date.now()}`);
    ids.orgIds.push(draftOrgId);
    const draftQueueId = (
      await createQueue(draftOrgId, draftOwner.id, { mode: 'attendance', name: 'draft-event' })
    ).id;
    ids.queueIds.push(draftQueueId);
    await sql`update queues set visibility = 'listed', category = 'community'
              where id = ${draftQueueId}`;
    await sql`update queue_translations set city = 'Yerevan'
              where queue_id = ${draftQueueId} and locale = 'en'`;
    draftOccurrenceId = await createOccurrence(draftOwner.token, draftQueueId, startsAt, endsAt);

    // Paused queue with an upcoming occurrence — must stay out of the feed.
    const pausedQueueId = (
      await createQueue(orgId, owner.id, {
        mode: 'attendance',
        name: 'paused-event',
        status: 'paused',
      })
    ).id;
    ids.queueIds.push(pausedQueueId);
    await sql`update queues set visibility = 'listed', category = 'community'
              where id = ${pausedQueueId}`;
    await sql`update queue_translations set city = 'Yerevan'
              where queue_id = ${pausedQueueId} and locale = 'en'`;
    pausedOccurrenceId = await createOccurrence(owner.token, pausedQueueId, startsAt, endsAt);

    // Direct-link (organization-less) attendance queue: never in the feed, but
    // its public page and the attendee's registration list must still work.
    const orgless = await sql.begin(async (tx) => {
      const [row] = await tx<{ id: string }[]>`
        insert into queues (organization_id, owner_id, mode, status, category, visibility)
        values (null, ${owner.id}, 'attendance', 'active', 'other', 'unlisted')
        returning id`;
      await tx`
        insert into queue_translations (queue_id, locale, name, updated_by)
        values (${row.id}, 'en', 'direct-event', ${owner.id})`;
      return row;
    });
    ids.queueIds.push(orgless.id);
    orglessOccurrenceId = await createOccurrence(owner.token, orgless.id, startsAt, endsAt);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('lists upcoming occurrences with queue, organization and cover data', async () => {
    const { occurrences } = await feed();
    const idsInFeed = occurrences.map((o) => o.id);
    expect(idsInFeed).toContain(occurrenceId);
    expect(idsInFeed).not.toContain(hiddenOccurrenceId);
    expect(idsInFeed).not.toContain(pastOccurrenceId);
    expect(idsInFeed).not.toContain(draftOccurrenceId);
    expect(idsInFeed).not.toContain(pausedOccurrenceId);
    expect(idsInFeed).not.toContain(orglessOccurrenceId);

    const row = occurrences.find((o) => o.id === occurrenceId)!;
    expect(row.queueId).toBe(queueId);
    expect(row.queueName).toBe('discovery-event');
    expect(row.category).toBe('community');
    expect(row.city).toBe('Yerevan');
    expect(row.coverImageUrl).toBeNull();
    expect(row.goingCount).toBe(0);
    expect(row.startsAt).toBe(startsAt.toISOString());
  });

  it('mixes editorial and attendance events before filtering and pagination without creating attendance actions', async () => {
    const city = `Editorial-${config.jobScope}`;
    const editorialIds: string[] = [];
    await sql`update queue_translations set city=${city} where queue_id=${queueId} and locale='en'`;
    try {
      for (const status of ['published', 'draft', 'disabled']) {
        const [row] =
          await sql`insert into editorial_events(scope,country_code,facts,category,translations,status,published_at,verified)
          values(${config.jobScope},'AM',${sql.json({
            title: 'My festival',
            description: '',
            country: 'AM',
            city,
            start: new Date(startsAt.getTime() - 3600_000).toISOString(),
            sourceUrl: 'https://example.org/fair',
            officialUrl: 'https://example.org/fair',
          })},
            'festival',${sql.json({ en: { title: 'My festival', sentences: ['I am curious about this festival.'] }, es: { title: 'Mi festival', sentences: ['Me interesa este festival.'] } })},${status},now(),true) returning id`;
        editorialIds.push(row.id);
      }
      const query = `?includeEditorial=true&category=community&city=${encodeURIComponent(city)}&limit=1`;
      expect((await feed(query.replace('includeEditorial=true&', ''))).occurrences[0]?.id).toBe(
        occurrenceId,
      );
      const first = await feed(query);
      expect(first.occurrences[0]).toMatchObject({
        id: editorialIds[0],
        editorialId: editorialIds[0],
        queueId: null,
        category: 'community',
        latitude: null,
        longitude: null,
      });
      expect((await feed(query + '&offset=1')).occurrences[0]?.id).toBe(occurrenceId);
      expect((await feed(query + '&locale=es')).occurrences[0]?.queueName).toBe('Mi festival');
      expect((await feed(query.replace('community', 'sports'))).occurrences).toEqual([]);
      expect((await feed(query + '&from=' + startsAt.toISOString())).occurrences[0]?.id).toBe(
        occurrenceId,
      );
      const result = await (
        await getApp()
      ).inject({
        method: 'POST',
        url: `/api/attendance/occurrences/${editorialIds[0]}/rsvp`,
        payload: { rsvpStatus: 'going', firstName: 'Guest', email: 'guest@example.test' },
      });
      expect(result.statusCode).toBe(404);
    } finally {
      await sql`update queue_translations set city='Yerevan' where queue_id=${queueId} and locale='en'`;
      await sql`delete from editorial_events where id=any(${editorialIds})`;
      await sql`delete from discovery_changes where entity_id=any(${editorialIds})`;
    }
  });

  it('localizes queue and organization names to the requested locale', async () => {
    const ru = await feed('?locale=ru');
    const row = ru.occurrences.find((o) => o.id === occurrenceId)!;
    expect(row.queueName).toBe('День открытых дверей');
    expect(row.organizationName).toBe('Академия будущего');
    // Fields without a translation fall back to the source row.
    expect(row.city).toBe('Yerevan');

    // A locale without any row falls back to the source text.
    const de = await feed('?locale=de');
    const fallback = de.occurrences.find((o) => o.id === occurrenceId)!;
    expect(fallback.queueName).toBe('discovery-event');
  });

  it('exposes finished events only through the explicit paged archive', async () => {
    const result = await feed('?period=past&category=community&city=Yerevan');
    expect(result.occurrences.map((o) => o.id)).toContain(pastOccurrenceId);
    expect(result.occurrences.map((o) => o.id)).not.toContain(occurrenceId);
    expect(result.occurrences.every((o) => new Date(String(o.endsAt)).getTime() < Date.now())).toBe(
      true,
    );
    const first = await feed('?period=past&category=community&limit=1');
    const second = await feed('?period=past&category=community&limit=1&offset=1');
    expect(second.occurrences.map((o) => o.id)).not.toContain(first.occurrences[0]?.id);
    const app = await getApp();
    for (const query of ['period=all', 'offset=-1', 'offset=1.5', 'offset=nope']) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/attendance/occurrences?${query}`,
      });
      expect(response.statusCode).toBe(400);
    }
  });

  it('filters by category and city without leaking other rows', async () => {
    const byCategory = await feed('?category=community');
    expect(byCategory.occurrences.map((o) => o.id)).toContain(occurrenceId);
    expect(byCategory.occurrences.every((o) => o.category === 'community')).toBe(true);

    const otherCategory = await feed('?category=sports');
    expect(otherCategory.occurrences.map((o) => o.id)).not.toContain(occurrenceId);

    const byCity = await feed('?city=Yerevan');
    expect(byCity.occurrences.map((o) => o.id)).toContain(occurrenceId);

    const otherCity = await feed(`?city=Nowhere-${Date.now()}`);
    expect(otherCity.occurrences.map((o) => o.id)).not.toContain(occurrenceId);

    const byCountry = await feed('?country=AM');
    expect(byCountry.occurrences.map((o) => o.id)).toContain(occurrenceId);

    const otherCountry = await feed('?country=US');
    expect(otherCountry.occurrences.map((o) => o.id)).not.toContain(occurrenceId);
  });

  it('filters by from/to window', async () => {
    const afterStart = await feed(`?from=${new Date(startsAt.getTime() + 3600_000).toISOString()}`);
    expect(afterStart.occurrences.map((o) => o.id)).not.toContain(occurrenceId);

    const beforeStart = await feed(`?to=${new Date(startsAt.getTime() - 60_000).toISOString()}`);
    expect(beforeStart.occurrences.map((o) => o.id)).not.toContain(occurrenceId);

    const window = await feed(
      `?from=${new Date(startsAt.getTime() - 60_000).toISOString()}&to=${new Date(
        startsAt.getTime() + 60_000,
      ).toISOString()}`,
    );
    expect(window.occurrences.map((o) => o.id)).toContain(occurrenceId);
  });

  it('rejects invalid from/to/limit and honours limit', async () => {
    const app = await getApp();
    const badFrom = await app.inject({
      method: 'GET',
      url: '/api/attendance/occurrences?from=not-a-date',
    });
    expect(badFrom.statusCode).toBe(400);
    const badLimit = await app.inject({
      method: 'GET',
      url: '/api/attendance/occurrences?limit=0',
    });
    expect(badLimit.statusCode).toBe(400);

    const limited = await feed('?limit=1');
    expect(limited.occurrences.length).toBeLessThanOrEqual(1);
  });

  it('returns my registrations to the caller only', async () => {
    const app = await getApp();
    const rsvp = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/rsvp`,
      headers: auth(attendee.token),
      payload: { rsvpStatus: 'going' },
    });
    expect(rsvp.statusCode, rsvp.body).toBe(200);

    const withGoing = await feed(`?from=${startsAt.toISOString()}`);
    expect(withGoing.occurrences.find((o) => o.id === occurrenceId)?.goingCount).toBe(1);

    const mine = await app.inject({
      method: 'GET',
      url: '/api/attendance/my-registrations',
      headers: auth(attendee.token),
    });
    expect(mine.statusCode).toBe(200);
    const rows = (
      mine.json() as {
        registrations: Array<{
          id: string;
          rsvpStatus: string;
          occurrence: { id: string; queueName: string; startsAt: string };
        }>;
      }
    ).registrations;
    const row = rows.find((r) => r.occurrence.id === occurrenceId);
    expect(row).toBeDefined();
    expect(row!.rsvpStatus).toBe('going');
    expect(row!.occurrence.queueName).toBe('discovery-event');
    expect(row!.occurrence.startsAt).toBe(startsAt.toISOString());

    const others = await app.inject({
      method: 'GET',
      url: '/api/attendance/my-registrations',
      headers: auth(outsider.token),
    });
    expect(
      (others.json() as { registrations: Array<{ occurrence: { id: string } }> }).registrations.map(
        (r) => r.occurrence.id,
      ),
    ).not.toContain(occurrenceId);

    // Cancelled registrations stay in the list; the client groups them.
    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/attendance/registrations/${row!.id}/cancel`,
      headers: auth(attendee.token),
    });
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    const after = await app.inject({
      method: 'GET',
      url: '/api/attendance/my-registrations',
      headers: auth(attendee.token),
    });
    const afterRow = (
      after.json() as { registrations: Array<{ id: string; rsvpStatus: string }> }
    ).registrations.find((r) => r.id === row!.id);
    expect(afterRow?.rsvpStatus).toBe('cancelled');
  });

  it('keeps direct-link (organization-less) events reachable end-to-end', async () => {
    const app = await getApp();
    const rsvp = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${orglessOccurrenceId}/rsvp`,
      headers: auth(attendee.token),
      payload: { rsvpStatus: 'going' },
    });
    expect(rsvp.statusCode, rsvp.body).toBe(200);

    const publicPage = await app.inject({
      method: 'GET',
      url: `/api/attendance/occurrences/${orglessOccurrenceId}`,
    });
    expect(publicPage.statusCode).toBe(200);
    expect(
      (publicPage.json() as { occurrence: { organizationName: string } }).occurrence
        .organizationName,
    ).toBe('');

    const mine = await app.inject({
      method: 'GET',
      url: '/api/attendance/my-registrations',
      headers: auth(attendee.token),
    });
    expect(
      (mine.json() as { registrations: Array<{ occurrence: { id: string } }> }).registrations.map(
        (r) => r.occurrence.id,
      ),
    ).toContain(orglessOccurrenceId);
  });

  it('orders by registration count with sort=popular (K5)', async () => {
    const app = await getApp();
    // An earlier occurrence with no registrations vs. the later one we RSVP to:
    // 'soon' puts the earlier first, 'popular' must invert that.
    const earlier = new Date(Date.now() + 12 * 3600_000);
    const popularOccurrenceId = await createOccurrence(
      owner.token,
      queueId,
      earlier,
      new Date(earlier.getTime() + 3600_000),
    );

    const rsvp = await app.inject({
      method: 'POST',
      url: `/api/attendance/occurrences/${occurrenceId}/rsvp`,
      headers: auth(outsider.token),
      payload: { rsvpStatus: 'going' },
    });
    expect(rsvp.statusCode, rsvp.body).toBe(200);

    const popular = await feed('?sort=popular');
    const pIds = popular.occurrences.map((o) => o.id);
    expect(pIds.indexOf(occurrenceId)).toBeLessThan(pIds.indexOf(popularOccurrenceId));

    const soon = await feed();
    const sIds = soon.occurrences.map((o) => o.id);
    expect(sIds.indexOf(popularOccurrenceId)).toBeLessThan(sIds.indexOf(occurrenceId));

    const bad = await app.inject({ method: 'GET', url: '/api/attendance/occurrences?sort=nope' });
    expect(bad.statusCode).toBe(400);
  });
});
