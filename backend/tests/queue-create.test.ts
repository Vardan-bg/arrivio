import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import { auth, cleanupFixture, closeApp, createOrg, createUser, getApp, login } from './helpers';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('queue creation (translations-only content)', () => {
  let ownerToken = '';
  let ownerId = '';
  let orgId = '';

  beforeAll(async () => {
    const owner = await createUser(`qc-owner-${Date.now()}@arrivio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = await login(owner.email);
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

    const [row] = await sql<{ locale: string; name: string; city: string }[]>`
      select locale, name, city from queue_translations where queue_id = ${queue.id}`;
    expect(row.locale).toBe('en');
    expect(row.name).toBe('New Queue');
    expect(row.city).toBe('Yerevan');
  });

  it('refuses a caller who is not a queue owner', async () => {
    const app = await getApp();
    const plain = await createUser(`qc-plain-${Date.now()}@arrivio.test`, {});
    ids.userIds.push(plain.id);
    const token = await login(plain.email);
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
    const other = await createUser(`qc-other-${Date.now()}@arrivio.test`, { isOwner: true });
    ids.userIds.push(other.id);
    const otherToken = await login(other.email);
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
});
