import type { FastifyInstance } from 'fastify';

import { buildApp } from '../src/app';
import { sql } from '../src/db';

export interface TestIds {
  orgIds: string[];
  queueIds: string[];
  userIds: string[];
}

let app: FastifyInstance | null = null;

export async function getApp(): Promise<FastifyInstance> {
  if (!app) {
    app = await buildApp();
  }
  return app;
}

export async function closeApp(): Promise<void> {
  if (app) {
    await app.close();
    app = null;
  }
}

export function auth(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

export async function createUser(
  email: string,
  opts: { isOwner?: boolean; isOperator?: boolean } = {},
): Promise<{ id: string; email: string }> {
  const app = await getApp();
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/signup',
    payload: { email, password: 'testpass123', isOwner: opts.isOwner ?? false, isOperator: opts.isOperator ?? false },
  });
  if (res.statusCode !== 201 && res.statusCode !== 200) {
    throw new Error(`signup failed (${res.statusCode}): ${res.body}`);
  }
  const body = res.json() as { user: { id: string; email: string } };
  return body.user;
}

export async function login(email: string): Promise<string> {
  const app = await getApp();
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password: 'testpass123' },
  });
  if (res.statusCode !== 200) {
    throw new Error(`login failed (${res.statusCode}): ${res.body}`);
  }
  return (res.json() as { token: string }).token;
}

/**
 * One account = one organization, created automatically at signup. This
 * returns that organization, renaming it for readability in test data.
 */
export async function createOrg(token: string, name: string): Promise<string> {
  const app = await getApp();
  const meRes = await app.inject({ method: 'GET', url: '/api/orgs', headers: auth(token) });
  if (meRes.statusCode !== 200) {
    throw new Error(`getOrg failed (${meRes.statusCode}): ${meRes.body}`);
  }
  const org = (meRes.json() as { org: { id: string } | null }).org;
  if (!org) {
    throw new Error('no organization auto-created for account');
  }
  const patch = await app.inject({
    method: 'PATCH',
    url: `/api/orgs/${org.id}`,
    payload: { name },
    headers: auth(token),
  });
  if (patch.statusCode !== 200) {
    throw new Error(`renameOrg failed (${patch.statusCode}): ${patch.body}`);
  }
  return org.id;
}

export async function createQueue(
  orgId: string,
  ownerId: string,
  opts: {
    mode?: string;
    name: string;
    status?: string;
    isPaid?: boolean;
    price?: number;
    currency?: string;
    capacity?: number;
  } = { name: 'q' },
): Promise<{ id: string }> {
  const mode = opts.mode ?? 'queue';
  const status = opts.status ?? 'active';
  // A booking queue can only be active with a staffed service (DB trigger), so
  // create it paused, add a service + operator, then activate it.
  const rows = await sql`
    insert into queues (organization_id, owner_id, name, mode, status, is_paid, ticket_price, currency, capacity)
    values (
      ${orgId},
      ${ownerId},
      ${opts.name},
      ${mode},
      ${mode === 'booking' && status === 'active' ? 'paused' : status},
      ${opts.isPaid ?? false},
      ${opts.price ?? null},
      ${opts.currency ?? 'USD'},
      ${opts.capacity ?? null}
    )
    returning id`;
  const queue = rows[0] as { id: string };
  if (mode === 'booking' && status === 'active') {
    const asgn = await sql`
      insert into queue_assignments (queue_id, name, scope, sort_order)
      values (${queue.id}, 'Default', 'queue', 0) returning id`;
    await sql`
      insert into operator_assignments (operator_id, assignment_id, queue_id)
      values (${ownerId}, ${asgn[0].id}, ${queue.id})`;
    await sql`update queues set status = 'active' where id = ${queue.id}`;
  }
  return queue;
}

export async function cleanupFixture(ids: TestIds): Promise<void> {
  if (ids.queueIds.length) {
    await sql`delete from payment_intents where queue_id in ${sql(ids.queueIds)}`;
    await sql`delete from tickets where queue_id in ${sql(ids.queueIds)}`;
    await sql`delete from queue_assignments where queue_id in ${sql(ids.queueIds)}`;
    await sql`delete from queues where id in ${sql(ids.queueIds)}`;
  }
  if (ids.orgIds.length) {
    await sql`delete from organizations where id in ${sql(ids.orgIds)}`;
  }
  if (ids.userIds.length) {
    // Account-subscription intents are user-scoped (queue_id is null), so they
    // are not caught by the queue-scoped delete above.
    await sql`delete from payment_intents where user_id in ${sql(ids.userIds)}`;
    await sql`delete from auth.users where id in ${sql(ids.userIds)}`;
  }
}