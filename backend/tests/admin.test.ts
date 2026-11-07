import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  auth,
  cleanupFixture,
  closeApp,
  createQueue,
  createUser,
  fixtureToken,
  getApp,
} from './helpers';
import { sql } from '../src/db';

const ids = {
  orgIds: [] as string[],
  queueIds: [] as string[],
  userIds: [] as string[],
  intentIds: [] as string[],
};

describe('platform admin console', () => {
  let adminToken = '';
  let adminEmail = '';
  let adminId = '';
  let orgId = '';
  let ownerToken = '';

  beforeAll(async () => {
    const app = await getApp();
    const admin = await createUser(`admin-${Date.now()}@attndio.test`);
    adminId = admin.id;
    adminEmail = admin.email;
    ids.userIds.push(admin.id);
    await sql`update profiles set is_admin = true where id = ${admin.id}`;
    adminToken = fixtureToken(admin.email);

    const owner = await createUser(`admin-owner-${Date.now()}@attndio.test`, { isOwner: true });
    ids.userIds.push(owner.id);
    ownerToken = fixtureToken(owner.email);
    const meRes = await app.inject({ method: 'GET', url: '/api/orgs', headers: auth(ownerToken) });
    orgId = (meRes.json() as { org: { id: string } }).org.id;
    ids.orgIds.push(orgId);
  });

  afterAll(async () => {
    if (ids.intentIds.length) {
      await sql`delete from payment_intents where id in ${sql(ids.intentIds)}`;
    }
    await cleanupFixture(ids);
    await closeApp();
  });

  it('refuses non-admin accounts on every console endpoint', async () => {
    const app = await getApp();
    const plain = await createUser(`plain-admin-${Date.now()}@attndio.test`, {});
    ids.userIds.push(plain.id);
    const token = fixtureToken(plain.email);

    for (const url of [
      '/api/admin/dashboard',
      '/api/admin/health',
      '/api/admin/users',
      '/api/admin/queues',
    ]) {
      const res = await app.inject({ method: 'GET', url, headers: auth(token) });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: 'forbidden' });
    }
  });

  it('refuses unauthenticated access', async () => {
    const app = await getApp();
    for (const url of ['/api/admin/dashboard', '/api/admin/health']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(401);
    }
  });

  it('serves monitoring data only through the dedicated admin health endpoint', async () => {
    const app = await getApp();
    const health = await app.inject({
      method: 'GET',
      url: '/api/admin/health',
      headers: auth(adminToken),
    });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ stale: true, history: [], services: [] });

    const dashboard = await app.inject({
      method: 'GET',
      url: '/api/admin/dashboard',
      headers: auth(adminToken),
    });
    expect(dashboard.statusCode).toBe(200);
    expect(dashboard.json()).not.toHaveProperty('serviceMonitoring');
  });

  it('returns a zero-filled daily series and totals', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/dashboard?days=7',
      headers: auth(adminToken),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      days: number;
      series: {
        date: string;
        users: number;
        orgs: number;
        queues: number;
        bookings: number;
        rsvps: number;
      }[];
      totals: {
        users: number;
        orgs: number;
        queues: number;
        active_queues: number;
        bookings_7d: number;
        bookings_30d: number;
        rsvps_7d: number;
        rsvps_30d: number;
      };
      signals: {
        stuck_payments: number;
        failed_notifications: number;
        notification_backlog: number;
        email_failures: number;
        unstaffed_queues: number;
      };
      subscriptions: { plan_id: string; kind: string; total: number; active: number }[];
    };
    expect(body.days).toBe(7);
    // generate_series keeps the chart continuous: exactly `days` points, dates
    // strictly increasing, every metric a non-negative number.
    expect(body.series).toHaveLength(7);
    expect(body.series.every((p, i) => i === 0 || p.date > body.series[i - 1].date)).toBe(true);
    expect(
      body.series.every(
        (p) => p.users >= 0 && p.orgs >= 0 && p.queues >= 0 && p.bookings >= 0 && p.rsvps >= 0,
      ),
    ).toBe(true);
    expect(body.totals.users).toBeGreaterThanOrEqual(1);
    expect(body.totals.orgs).toBeGreaterThanOrEqual(1);
    expect(body.subscriptions.some((s) => s.plan_id === 'free')).toBe(true);
    expect(body.subscriptions.some((s) => s.plan_id === 'consumer_free')).toBe(true);
    for (const key of [
      'stuck_payments',
      'failed_notifications',
      'notification_backlog',
      'email_failures',
      'unstaffed_queues',
    ] as const) {
      expect(Number.isInteger(body.signals[key])).toBe(true);
      expect(body.signals[key]).toBeGreaterThanOrEqual(0);
    }
  });

  it('clamps the days window', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/dashboard?days=999',
      headers: auth(adminToken),
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { days: number }).days).toBe(90);
  });

  it('counts stuck pending payment intents (pending > 1h)', async () => {
    const app = await getApp();
    const before = await app.inject({
      method: 'GET',
      url: '/api/admin/dashboard',
      headers: auth(adminToken),
    });
    const beforeCount = (before.json() as { signals: { stuck_payments: number } }).signals
      .stuck_payments;

    const queue = await createQueue(orgId, adminId, { name: 'Stuck queue', mode: 'queue' });
    ids.queueIds.push(queue.id);
    const [order] = await sql<{ v: string }[]>`select nextval('ameria_order_id_seq')::bigint as v`;
    const [stuck] = await sql<{ id: string }[]>`
      insert into payment_intents (queue_id, user_id, slot_start, platform, amount, currency, status, order_id, created_at, updated_at)
      values (${queue.id}, ${adminId}, now() + interval '1 day', 'web', 10, 'USD', 'pending', ${Number(order.v)}, now() - interval '2 hours', now() - interval '2 hours')
      returning id`;
    ids.intentIds.push(stuck.id);
    // A fresh pending intent is not stuck yet.
    const [freshOrder] = await sql<
      { v: string }[]
    >`select nextval('ameria_order_id_seq')::bigint as v`;
    const [fresh] = await sql<{ id: string }[]>`
      insert into payment_intents (queue_id, user_id, slot_start, platform, amount, currency, status, order_id)
      values (${queue.id}, ${adminId}, now() + interval '1 day', 'web', 10, 'USD', 'pending', ${Number(freshOrder.v)})
      returning id`;
    ids.intentIds.push(fresh.id);

    // Unresolved authorization/recovery states must remain visible to operations.
    for (const state of ['authorized', 'processing']) {
      const [next] = await sql<{ v: string }[]>`select nextval('ameria_order_id_seq')::bigint as v`;
      const [held] = await sql<{ id: string }[]>`insert into payment_intents
        (queue_id,user_id,platform,amount,currency,status,order_id,created_at)
        values (${queue.id},${adminId},'web',10,'USD',${state},${Number(next.v)},now()-interval '2 hours') returning id`;
      ids.intentIds.push(held.id);
    }

    const after = await app.inject({
      method: 'GET',
      url: '/api/admin/dashboard',
      headers: auth(adminToken),
    });
    const afterCount = (after.json() as { signals: { stuck_payments: number } }).signals
      .stuck_payments;
    expect(afterCount).toBe(beforeCount + 3);
  });

  it('counts active queues without an operator as unstaffed', async () => {
    const app = await getApp();
    const before = await app.inject({
      method: 'GET',
      url: '/api/admin/dashboard',
      headers: auth(adminToken),
    });
    const beforeCount = (before.json() as { signals: { unstaffed_queues: number } }).signals
      .unstaffed_queues;

    // Walk-in queues can be active without staff (only booking queues are
    // guarded by the activation trigger), so this is the unstaffed case.
    const queue = await createQueue(orgId, adminId, { name: 'No staff queue', mode: 'queue' });
    ids.queueIds.push(queue.id);

    const after = await app.inject({
      method: 'GET',
      url: '/api/admin/dashboard',
      headers: auth(adminToken),
    });
    const afterCount = (after.json() as { signals: { unstaffed_queues: number } }).signals
      .unstaffed_queues;
    expect(afterCount).toBe(beforeCount + 1);

    const list = await app.inject({
      method: 'GET',
      url: '/api/admin/queues?status=active',
      headers: auth(adminToken),
    });
    const rows = (list.json() as { queues: { id: string; staffed: boolean }[] }).queues;
    const row = rows.find((q) => q.id === queue.id);
    expect(row?.staffed).toBe(false);
  });

  it('searches users by email with pagination', async () => {
    const app = await getApp();
    const needle = `findme-admin-${Date.now()}@attndio.test`;
    const user = await createUser(needle);
    ids.userIds.push(user.id);

    const hit = await app.inject({
      method: 'GET',
      url: `/api/admin/users?q=${encodeURIComponent(needle)}`,
      headers: auth(adminToken),
    });
    expect(hit.statusCode).toBe(200);
    const found = (
      hit.json() as {
        users: {
          id: string;
          email: string;
          ticket_count: number;
          active_tickets: number;
          is_admin: boolean;
        }[];
        total: number;
      }
    ).users;
    const row = found.find((u) => u.id === user.id);
    expect(row?.email).toBe(needle);
    expect(row?.ticket_count).toBe(0);
    expect(row?.active_tickets).toBe(0);
    expect(row?.is_admin).toBe(false);

    const miss = await app.inject({
      method: 'GET',
      url: '/api/admin/users?q=zzz-no-such-user-zzz',
      headers: auth(adminToken),
    });
    expect((miss.json() as { total: number }).total).toBe(0);

    const paged = await app.inject({
      method: 'GET',
      url: '/api/admin/users?limit=2&offset=0',
      headers: auth(adminToken),
    });
    const page = paged.json() as { users: unknown[]; total: number };
    expect(page.users.length).toBeLessThanOrEqual(2);
    expect(page.total).toBeGreaterThanOrEqual(1);
  });

  it('lists queues with status filter, search and staffed flag', async () => {
    const app = await getApp();
    const active = await createQueue(orgId, adminId, {
      name: 'Active console queue',
      mode: 'queue',
    });
    ids.queueIds.push(active.id);
    const paused = await createQueue(orgId, adminId, {
      name: 'Paused console queue',
      mode: 'queue',
      status: 'paused',
    });
    ids.queueIds.push(paused.id);

    const byStatus = await app.inject({
      method: 'GET',
      url: '/api/admin/queues?status=paused',
      headers: auth(adminToken),
    });
    expect(byStatus.statusCode).toBe(200);
    const pausedRows = (byStatus.json() as { queues: { id: string; status: string }[] }).queues;
    expect(pausedRows.every((q) => q.status === 'paused')).toBe(true);
    expect(pausedRows.some((q) => q.id === paused.id)).toBe(true);
    expect(pausedRows.some((q) => q.id === active.id)).toBe(false);

    const byName = await app.inject({
      method: 'GET',
      url: '/api/admin/queues?q=Paused+console',
      headers: auth(adminToken),
    });
    const named = (byName.json() as { queues: { id: string }[] }).queues;
    expect(named.some((q) => q.id === paused.id)).toBe(true);
    expect(named.some((q) => q.id === active.id)).toBe(false);

    const badStatus = await app.inject({
      method: 'GET',
      url: '/api/admin/queues?status=zzz',
      headers: auth(adminToken),
    });
    expect(badStatus.statusCode).toBe(400);
  });

  it('shows the owner email and active ticket load on queue rows', async () => {
    const app = await getApp();
    const queue = await createQueue(orgId, adminId, { name: 'Owner link queue', mode: 'queue' });
    ids.queueIds.push(queue.id);

    const [ticket] = await sql<{ id: string }[]>`
      insert into tickets (queue_id, user_id, status, position, slot_start, booking_time)
      values (${queue.id}, ${adminId}, 'waiting', 1, now() + interval '2 hours', now())
      returning id`;
    expect(ticket.id).toBeTruthy();

    const res = await app.inject({
      method: 'GET',
      url: `/api/admin/queues?q=${encodeURIComponent('Owner link queue')}`,
      headers: auth(adminToken),
    });
    const rows = (
      res.json() as {
        queues: { id: string; owner_email: string; active_tickets: number; staffed: boolean }[];
      }
    ).queues;
    const row = rows.find((q) => q.id === queue.id);
    expect(row?.owner_email).toBe(adminEmail);
    expect(row?.active_tickets).toBeGreaterThanOrEqual(1);
    expect(row?.staffed).toBe(false);
  });
});
