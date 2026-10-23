import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { cleanupFixture, closeApp, createQueue, createUser, getApp, fixtureToken, auth } from './helpers';
import { sql } from '../src/db';

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('organization review gate', () => {
  let ownerToken = '';
  let ownerId = '';
  let orgId = '';

  beforeAll(async () => {
    const app = await getApp();
    const owner = await createUser(`owner-rev-${Date.now()}@attndio.test`, { isOwner: true });
    ownerId = owner.id;
    ids.userIds.push(owner.id);
    ownerToken = fixtureToken(owner.email);
    // The org is auto-created by the profiles trigger; keep its placeholder name.
    const meRes = await app.inject({ method: 'GET', url: '/api/orgs', headers: auth(ownerToken) });
    orgId = (meRes.json() as { org: { id: string } }).org.id;
    ids.orgIds.push(orgId);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('stores default_locale on create and rejects an unknown locale', async () => {
    const app = await getApp();
    const user = await createUser(`org-locale-${Date.now()}@attndio.test`);
    ids.userIds.push(user.id);
    const token = fixtureToken(user.email);

    const bad = await app.inject({
      method: 'POST',
      url: '/api/orgs',
      headers: auth(token),
      payload: { name: 'Locale Org', default_locale: 'zz-ZZ' },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'unknown_locale' });

    const ok = await app.inject({
      method: 'POST',
      url: '/api/orgs',
      headers: auth(token),
      payload: { name: 'Locale Org', default_locale: 'hy' },
    });
    expect(ok.statusCode).toBe(200);
    const org = (ok.json() as { org: { id: string; default_locale: string } }).org;
    ids.orgIds.push(org.id);
    expect(org.default_locale).toBe('hy');
  });

  it('rejects submit while the org is incomplete', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/submit`,
      headers: auth(ownerToken),
    });
    expect(res.statusCode).toBe(400);
    const body = res.json() as { error: string; missing: string[] };
    expect(body.error).toBe('org_incomplete');
    expect(body.missing).toContain('name');
    expect(body.missing).toContain('category');
    expect(body.missing).toContain('queue');
  });

  it('still rejects without a queue once the fields are filled', async () => {
    const app = await getApp();
    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/orgs/${orgId}`,
      headers: auth(ownerToken),
      payload: {
        name: 'Bona Fide Salon',
        category: 'retail',
        country: 'Armenia',
        city: 'Yerevan',
        address: '1 Main St',
        contact_email: 'hi@salon.test',
      },
    });
    expect(patch.statusCode).toBe(200);
    const res = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/submit`,
      headers: auth(ownerToken),
    });
    expect(res.statusCode).toBe(400);
    expect((res.json() as { missing: string[] }).missing).toEqual(['queue']);
  });

  it('accepts submit with a queue and marks the org pending', async () => {
    const app = await getApp();
    const q = await createQueue(orgId, ownerId, { name: 'c' });
    ids.queueIds.push(q.id);
    const res = await app.inject({
      method: 'POST',
      url: `/api/orgs/${orgId}/submit`,
      headers: auth(ownerToken),
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { org: { status: string } }).org.status).toBe('pending');
  });

  it('forbids a non-reviewer and allows a reviewer into the review queue', async () => {
    const app = await getApp();
    const plain = await createUser(`plain-${Date.now()}@attndio.test`, {});
    ids.userIds.push(plain.id);
    const plainToken = fixtureToken(plain.email);

    const denied = await app.inject({
      method: 'GET',
      url: '/api/admin/orgs?status=pending',
      headers: auth(plainToken),
    });
    expect(denied.statusCode).toBe(403);

    await sql`update profiles set is_reviewer = true where id = ${plain.id}`;

    const allowed = await app.inject({
      method: 'GET',
      url: '/api/admin/orgs?status=pending',
      headers: auth(plainToken),
    });
    expect(allowed.statusCode).toBe(200);
    const orgs = (allowed.json() as { orgs: { id: string; queue_count: number }[] }).orgs;
    const row = orgs.find((o) => o.id === orgId);
    expect(row).toBeTruthy();
    expect(row?.queue_count).toBe(1);

    const bundle = await app.inject({
      method: 'GET',
      url: `/api/admin/orgs/${orgId}`,
      headers: auth(plainToken),
    });
    expect(bundle.statusCode).toBe(200);
    expect((bundle.json() as { queues: unknown[] }).queues.length).toBe(1);
  });

  it('lists nearby organizations for the reviewer', async () => {
    const app = await getApp();
    await sql`update organizations set latitude = 40.1811, longitude = 44.5136 where id = ${orgId}`;

    const other = await createUser(`near-${Date.now()}@attndio.test`, { isOwner: true });
    ids.userIds.push(other.id);
    const otherRows = await sql<{ id: string }[]>`
      select id from organizations where owner_id = ${other.id}`;
    const otherOrgId = otherRows[0].id;
    ids.orgIds.push(otherOrgId);
    await sql`update organizations set latitude = 40.1815, longitude = 44.5141 where id = ${otherOrgId}`;

    const rev = await createUser(`rev-near-${Date.now()}@attndio.test`, {});
    ids.userIds.push(rev.id);
    await sql`update profiles set is_reviewer = true where id = ${rev.id}`;
    const revToken = fixtureToken(rev.email);

    const res = await app.inject({
      method: 'GET',
      url: `/api/admin/orgs/${orgId}`,
      headers: auth(revToken),
    });
    expect(res.statusCode).toBe(200);
    const { nearby } = res.json() as { nearby: { id: string; distance_km: number }[] };
    const row = nearby.find((n) => n.id === otherOrgId);
    expect(row).toBeTruthy();
    expect(Number(row?.distance_km)).toBeLessThan(1);
  });

  it('filters and paginates the review list', async () => {
    const app = await getApp();
    const rev = await createUser(`rev-list-${Date.now()}@attndio.test`, {});
    ids.userIds.push(rev.id);
    await sql`update profiles set is_reviewer = true where id = ${rev.id}`;
    const revToken = fixtureToken(rev.email);

    const byName = await app.inject({
      method: 'GET',
      url: '/api/admin/orgs?status=pending&q=Bona',
      headers: auth(revToken),
    });
    expect(byName.statusCode).toBe(200);
    const named = byName.json() as { orgs: { name: string }[]; total: number };
    expect(named.orgs.some((o) => o.name === 'Bona Fide Salon')).toBe(true);
    expect(named.total).toBeGreaterThanOrEqual(1);

    const byCategory = await app.inject({
      method: 'GET',
      url: '/api/admin/orgs?status=pending&category=retail',
      headers: auth(revToken),
    });
    const cats = byCategory.json() as { orgs: { category: string | null }[] };
    expect(cats.orgs.length).toBeGreaterThanOrEqual(1);
    expect(cats.orgs.every((o) => o.category === 'retail')).toBe(true);

    const noMatch = await app.inject({
      method: 'GET',
      url: '/api/admin/orgs?status=pending&q=zzz-no-match-zzz',
      headers: auth(revToken),
    });
    expect((noMatch.json() as { total: number }).total).toBe(0);

    const paged = await app.inject({
      method: 'GET',
      url: '/api/admin/orgs?status=pending&limit=1&offset=0',
      headers: auth(revToken),
    });
    const page = paged.json() as { orgs: unknown[]; total: number };
    expect(page.orgs.length).toBeLessThanOrEqual(1);
    expect(page.total).toBeGreaterThanOrEqual(1);
  });

  it('confirms the org via a reviewer', async () => {
    const app = await getApp();
    const rev = await createUser(`rev-${Date.now()}@attndio.test`, {});
    ids.userIds.push(rev.id);
    await sql`update profiles set is_reviewer = true where id = ${rev.id}`;
    const revToken = fixtureToken(rev.email);

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/admin/orgs/${orgId}/status`,
      headers: auth(revToken),
      payload: { status: 'confirmed' },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { org: { status: string } }).org.status).toBe('confirmed');
  });
});
