import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import { auth, closeApp, createOrg, createQueue, createUser, getApp, fixtureToken } from './helpers';

const stamp = Date.now();
const ownerEmail = `tr-owner-${stamp}@arrivio.test`;
const otherEmail = `tr-other-${stamp}@arrivio.test`;

let app: Awaited<ReturnType<typeof getApp>>;
let ownerToken = '';
let otherToken = '';
let orgId = '';
let queueId = '';
const userIds: string[] = [];

beforeAll(async () => {
  app = await getApp();
  const owner = await createUser(ownerEmail, { isOwner: true });
  userIds.push(owner.id);
  ownerToken = fixtureToken(ownerEmail);
  orgId = await createOrg(ownerToken, 'Trans Org');
  const queue = await createQueue(orgId, owner.id, { name: 'Trans Queue' });
  queueId = queue.id;

  const other = await createUser(otherEmail);
  userIds.push(other.id);
  otherToken = fixtureToken(otherEmail);
});

afterAll(async () => {
  if (queueId) {
    await sql`delete from queue_translations where queue_id = ${queueId}`;
    await sql`delete from queue_assignments where queue_id = ${queueId}`;
    await sql`delete from queues where id = ${queueId}`;
  }
  if (orgId) {
    await sql`delete from organization_translations where organization_id = ${orgId}`;
    await sql`delete from organizations where id = ${orgId}`;
  }
  if (userIds.length) await sql`delete from auth.users where id in ${sql(userIds)}`;
  await closeApp();
});

describe('translations', () => {
  it('rejects non-owners', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/hy`,
      headers: auth(otherToken),
      payload: { name: 'Hacked' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('upserts a non-default locale and reads it back', async () => {
    const put = await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/hy`,
      headers: auth(ownerToken),
      payload: { name: 'Թարգմանված', description: 'Նկարագրություն' },
    });
    expect(put.statusCode).toBe(200);

    const res = await app.inject({
      method: 'GET',
      url: `/api/orgs/${orgId}/translations`,
      headers: auth(ownerToken),
    });
    const body = res.json() as {
      defaultLocale: string;
      translations: { locale: string; name: string }[];
    };
    expect(body.defaultLocale).toBe('en');
    expect(body.translations.find((t) => t.locale === 'hy')?.name).toBe('Թարգմանված');
  });

  it('editing the default locale writes its source translation row', async () => {
    await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/en`,
      headers: auth(ownerToken),
      payload: { name: 'Canonical Name' },
    });
    const [org] = await sql<{ name: string }[]>`
      select name from organization_translations
      where organization_id = ${orgId} and locale = 'en'`;
    expect(org.name).toBe('Canonical Name');
  });

  it('stores a translatable structured address and reads it back (K6)', async () => {
    const put = await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/hy`,
      headers: auth(ownerToken),
      payload: {
        address: '5 Abovyan St',
        city: 'Yerevan',
        state_region: 'Yerevan',
        postcode: '0001',
        country: 'Armenia',
        country_code: 'AM',
      },
    });
    expect(put.statusCode).toBe(200);

    const [row] = await sql<
      { address: string; city: string; country: string; country_code: string }[]
    >`
      select address, city, country, country_code from organization_translations
      where organization_id = ${orgId} and locale = 'hy'`;
    expect(row.address).toBe('5 Abovyan St');
    expect(row.city).toBe('Yerevan');
    expect(row.country).toBe('Armenia');
    expect(row.country_code).toBe('AM');

    const res = await app.inject({
      method: 'GET',
      url: `/api/orgs/${orgId}/translations`,
      headers: auth(ownerToken),
    });
    const body = res.json() as {
      translations: { locale: string; city: string | null; postcode: string | null }[];
    };
    const hy = body.translations.find((t) => t.locale === 'hy');
    expect(hy?.city).toBe('Yerevan');
    expect(hy?.postcode).toBe('0001');
  });

  it('editing the default locale writes the source structured address (K6)', async () => {
    await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/en`,
      headers: auth(ownerToken),
      payload: { address: '1 Main St', city: 'Springfield', country: 'USA', country_code: 'US' },
    });
    const [org] = await sql<{ address: string; city: string; country: string }[]>`
      select address, city, country from organization_translations
      where organization_id = ${orgId} and locale = 'en'`;
    expect(org.address).toBe('1 Main St');
    expect(org.city).toBe('Springfield');
    expect(org.country).toBe('USA');
  });

  it('translates a queue', async () => {
    const put = await app.inject({
      method: 'PUT',
      url: `/api/queues/${queueId}/translations/hy`,
      headers: auth(ownerToken),
      payload: { name: 'Հերթ' },
    });
    expect(put.statusCode).toBe(200);
    const [row] = await sql<{ name: string }[]>`
      select name from queue_translations where queue_id = ${queueId} and locale = 'hy'`;
    expect(row.name).toBe('Հերթ');
  });

  it('stores a translatable structured address for a queue (K2 parity)', async () => {
    const put = await app.inject({
      method: 'PUT',
      url: `/api/queues/${queueId}/translations/hy`,
      headers: auth(ownerToken),
      payload: { address: '5 Abovyan St', city: 'Yerevan', country: 'Armenia', country_code: 'AM' },
    });
    expect(put.statusCode).toBe(200);
    const [row] = await sql<{ address: string; city: string; country: string }[]>`
      select address, city, country from queue_translations
      where queue_id = ${queueId} and locale = 'hy'`;
    expect(row.address).toBe('5 Abovyan St');
    expect(row.city).toBe('Yerevan');
    expect(row.country).toBe('Armenia');

    // The default locale writes its source translation row.
    await app.inject({
      method: 'PUT',
      url: `/api/queues/${queueId}/translations/en`,
      headers: auth(ownerToken),
      payload: { address: '1 Main St', city: 'Springfield' },
    });
    const [queue] = await sql<{ address: string; city: string }[]>`
      select address, city from queue_translations
      where queue_id = ${queueId} and locale = 'en'`;
    expect(queue.address).toBe('1 Main St');
    expect(queue.city).toBe('Springfield');
  });

  it('writes coordinates to the canonical row regardless of locale (K6)', async () => {
    await app.inject({
      method: 'PUT',
      url: `/api/queues/${queueId}/translations/hy`,
      headers: auth(ownerToken),
      payload: { latitude: 40.1772, longitude: 44.5035 },
    });
    const [queue] = await sql<{ latitude: number; longitude: number }[]>`
      select latitude, longitude from queues where id = ${queueId}`;
    expect(Number(queue.latitude)).toBeCloseTo(40.1772);
    expect(Number(queue.longitude)).toBeCloseTo(44.5035);

    const get = await app.inject({
      method: 'GET',
      url: `/api/queues/${queueId}/translations`,
      headers: auth(ownerToken),
    });
    const body = get.json() as { canonical: { latitude: number | null } };
    expect(Number(body.canonical.latitude)).toBeCloseTo(40.1772);
  });

  it('treats an identical save as a no-op without touching the manual marker', async () => {
    const payload = { name: 'Նույնը', description: 'Նկարագրություն' };
    const first = await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/hy`,
      headers: auth(ownerToken),
      payload,
    });
    expect(first.statusCode).toBe(200);
    expect((first.json() as { changed: boolean }).changed).toBe(true);

    const [before] = await sql<{ updated_at: Date; manual_edited_at: Date | null }[]>`
      select updated_at, manual_edited_at from organization_translations
      where organization_id = ${orgId} and locale = 'hy'`;
    expect(before.manual_edited_at).not.toBeNull();

    const second = await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/hy`,
      headers: auth(ownerToken),
      payload,
    });
    expect(second.statusCode).toBe(200);
    expect((second.json() as { changed: boolean }).changed).toBe(false);

    const [after] = await sql<{ updated_at: Date; manual_edited_at: Date | null }[]>`
      select updated_at, manual_edited_at from organization_translations
      where organization_id = ${orgId} and locale = 'hy'`;
    expect(after.updated_at.getTime()).toBe(before.updated_at.getTime());
    expect(after.manual_edited_at?.getTime()).toBe(before.manual_edited_at?.getTime());
  });

  it('does not bump the source row when the default-locale save is unchanged', async () => {
    const [org] = await sql<{ name: string; description: string | null }[]>`
      select name, description from organization_translations
      where organization_id = ${orgId} and locale = 'en'`;
    const [before] = await sql<{ updated_at: Date }[]>`
      select updated_at from organization_translations
      where organization_id = ${orgId} and locale = 'en'`;
    const res = await app.inject({
      method: 'PUT',
      url: `/api/orgs/${orgId}/translations/en`,
      headers: auth(ownerToken),
      payload: { name: org.name, description: org.description ?? '' },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { changed: boolean }).changed).toBe(false);
    const [after] = await sql<{ updated_at: Date }[]>`
      select updated_at from organization_translations
      where organization_id = ${orgId} and locale = 'en'`;
    expect(after.updated_at.getTime()).toBe(before.updated_at.getTime());
  });
});
