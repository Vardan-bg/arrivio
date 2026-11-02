import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  auth,
  cleanupFixture,
  closeApp,
  createOrg,
  createQueue,
  createUser,
  fixtureToken,
  getApp,
  login,
  registerUser,
} from './helpers';
import { sql } from '../src/db';
import { tokenHash } from '../src/lib/auth-session';
import { sendMail } from '../src/lib/email';
import { resetRateLimits } from '../src/lib/rate-limit';
import { resetTokenVersionCache } from '../src/lib/session-version';
import { POLICY_VERSIONS } from '../src/shared/legal';

vi.mock('../src/lib/email', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/email')>();
  return { ...actual, sendMail: vi.fn(async () => true) };
});

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

async function post(url: string, payload: Record<string, unknown>, token?: string) {
  return (await getApp()).inject({
    method: 'POST',
    url,
    payload,
    ...(token ? { headers: auth(token) } : {}),
  });
}

function consentPayload() {
  return {
    acceptedTerms: true,
    termsVersion: POLICY_VERSIONS.terms,
    privacyVersion: POLICY_VERSIONS.privacy,
  };
}

describe('account lifecycle', () => {
  beforeAll(async () => {
    await getApp();
  });

  beforeEach(() => {
    resetRateLimits();
    resetTokenVersionCache();
    vi.mocked(sendMail).mockClear();
    vi.mocked(sendMail).mockResolvedValue(true);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('requires current policy consent at signup and records both versions', async () => {
    const email = `consent-${randomUUID()}@attndio.test`;
    const missing = await post('/api/auth/signup', { email, password: 'testpass123' });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error).toBe('terms_required');

    const stale = await post('/api/auth/signup', {
      email,
      password: 'testpass123',
      acceptedTerms: true,
      termsVersion: '2020-01-01',
      privacyVersion: POLICY_VERSIONS.privacy,
    });
    expect(stale.statusCode).toBe(400);
    expect(stale.json().error).toBe('terms_version_mismatch');

    const user = await registerUser(email);
    ids.userIds.push(user.id);
    const consents = await sql<{ kind: string; version: string; email_hash: string }[]>`
      select kind, version, email_hash from account_consents
      where user_id = ${user.id} order by kind`;
    expect(consents.map((row) => row.kind)).toEqual(['privacy', 'terms']);
    expect(consents.every((row) => row.version === POLICY_VERSIONS[row.kind as 'terms' | 'privacy'])).toBe(
      true,
    );
    expect(consents[0].email_hash).not.toContain('@');
  });

  it('resets a forgotten password with a single-use hashed token and invalidates old sessions', async () => {
    const email = `reset-${randomUUID()}@attndio.test`;
    const user = await createUser(email);
    ids.userIds.push(user.id);

    const unknown = await post('/api/auth/password-reset/request', {
      email: `missing-${randomUUID()}@attndio.test`,
    });
    expect(unknown.statusCode).toBe(200);
    expect(unknown.json()).toEqual({ ok: true });

    const requested = await post('/api/auth/password-reset/request', { email });
    expect(requested.statusCode).toBe(200);
    const mail = vi.mocked(sendMail).mock.calls.at(-1)?.[0];
    expect(mail?.to).toBe(email);
    const token = /[?&]token=([^&\s]+)/.exec(mail?.text ?? '')?.[1];
    expect(token).toBeTruthy();

    const [row] = await sql<{ token_hash: string }[]>`
      select token_hash from password_reset_tokens where user_id = ${user.id}`;
    expect(row.token_hash).not.toBe(decodeURIComponent(token!));
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);

    const confirmed = await post('/api/auth/password-reset/confirm', {
      token: decodeURIComponent(token!),
      password: 'newpass456',
    });
    expect(confirmed.statusCode).toBe(200);

    const reuse = await post('/api/auth/password-reset/confirm', {
      token: decodeURIComponent(token!),
      password: 'another789',
    });
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json().error).toBe('invalid_token');

    const oldLogin = await post('/api/auth/login', { email, password: 'testpass123' });
    expect(oldLogin.statusCode).toBe(401);
    const newLogin = await post('/api/auth/login', { email, password: 'newpass456' });
    expect(newLogin.statusCode).toBe(200);

    const oldSession = await (await getApp()).inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: auth(user.token),
    });
    expect(oldSession.statusCode).toBe(401);
    expect(oldSession.json().error).toBe('session_expired');
  });

  it('rejects a reset token for a soft-deleted account without consuming it', async () => {
    const email = `reset-deleted-${randomUUID()}@attndio.test`;
    const user = await createUser(email);
    ids.userIds.push(user.id);
    await sql`update auth.users set deleted_at = now() where id = ${user.id}`;
    const rawToken = randomUUID();
    await sql`insert into password_reset_tokens (user_id, token_hash, expires_at)
      values (${user.id}, ${tokenHash(rawToken)}, now() + interval '1 hour')`;

    const confirmed = await post('/api/auth/password-reset/confirm', {
      token: rawToken,
      password: 'newpass456',
    });
    expect(confirmed.statusCode).toBe(400);
    expect(confirmed.json().error).toBe('invalid_token');

    const [row] = await sql<{ used_at: string | null }[]>`
      select used_at::text as used_at from password_reset_tokens
      where user_id = ${user.id}`;
    expect(row.used_at).toBeNull();
  });

  it('changes a password while signed in and returns a usable replacement token', async () => {
    const email = `change-${randomUUID()}@attndio.test`;
    const user = await createUser(email);
    ids.userIds.push(user.id);
    const token = await login(email);

    const wrong = await post(
      '/api/auth/password/change',
      { currentPassword: 'wrongpass', newPassword: 'newpass456' },
      token,
    );
    expect(wrong.statusCode).toBe(401);

    const changed = await post(
      '/api/auth/password/change',
      { currentPassword: 'testpass123', newPassword: 'newpass456' },
      token,
    );
    expect(changed.statusCode).toBe(200);
    const replacement = changed.json().token as string;
    expect(replacement.split('.')).toHaveLength(3);

    const oldSession = await (await getApp()).inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: auth(token),
    });
    expect(oldSession.statusCode).toBe(401);
    const newSession = await (await getApp()).inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: auth(replacement),
    });
    expect(newSession.statusCode).toBe(200);
  });

  it('deletes a customer account after re-authentication and keeps financial history', async () => {
    const owner = await createUser(`owner-delete-${randomUUID()}@attndio.test`, {
      isOwner: true,
    });
    ids.userIds.push(owner.id);
    const ownerToken = fixtureToken(owner.email);
    const orgId = await createOrg(ownerToken, `org-delete-${randomUUID()}`);
    ids.orgIds.push(orgId);
    const queue = await createQueue(orgId, owner.id, { name: 'delete' });
    ids.queueIds.push(queue.id);

    const customer = await registerUser(`customer-delete-${randomUUID()}@attndio.test`);
    ids.userIds.push(customer.id);
    const customerToken = customer.token;
    const booked = await post('/api/tickets/book', { queueId: queue.id }, customerToken);
    expect(booked.statusCode).toBe(200);
    const ticketId = booked.json().ticket.id as string;
    await sql`update tickets set payment_status = 'paid', amount_paid = 25, currency = 'USD'
      where id = ${ticketId}`;
    const [intent] = await sql<{ id: string }[]>`
      insert into payment_intents (user_id, queue_id, amount, currency, order_id, status)
      values (${customer.id}, ${queue.id}, 25, 'USD', nextval('ameria_order_id_seq')::bigint, 'completed')
      returning id`;
    await sql`insert into account_subscriptions (owner_id, kind, plan_id, started_at, expires_at)
      values (${customer.id}, 'consumer', 'consumer_premium', now(), now() + interval '30 days')
      on conflict (owner_id, kind) do update set plan_id = 'consumer_premium',
        started_at = now(), expires_at = now() + interval '30 days'`;
    await sql`insert into email_log (to_address, kind, sent) values (${customer.email}, 'test', true)`;

    // Populate the per-process token-version cache before deletion.
    const beforeMe = await (await getApp()).inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: auth(customerToken),
    });
    expect(beforeMe.statusCode).toBe(200);

    const wrongPassword = await post(
      '/api/account/delete',
      { password: 'wrongpass', confirmation: customer.email },
      customerToken,
    );
    expect(wrongPassword.statusCode).toBe(401);

    const wrongConfirmation = await post(
      '/api/account/delete',
      { password: 'testpass123', confirmation: 'not-my-email@test.invalid' },
      customerToken,
    );
    expect(wrongConfirmation.statusCode).toBe(400);
    expect(wrongConfirmation.json().error).toBe('confirmation_mismatch');

    const deleted = await post(
      '/api/account/delete',
      { password: 'testpass123', confirmation: customer.email },
      customerToken,
    );
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({ deleted: true });

    // The confirmation itself must not recreate the erased mailbox in the send
    // log (the route deletes the old rows, then sends with `skipLog`).
    const deletionMail = vi
      .mocked(sendMail)
      .mock.calls.find(([mail]) => mail.kind === 'account_deleted')?.[0];
    expect(deletionMail?.skipLog).toBe(true);

    const afterMe = await (await getApp()).inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: auth(customerToken),
    });
    expect(afterMe.statusCode).toBe(401);

    expect(await sql`select 1 from auth.users where id = ${customer.id}`).toHaveLength(0);
    expect(await sql`select 1 from profiles where id = ${customer.id}`).toHaveLength(0);
    const [ticket] = await sql<{ user_id: string | null; amount_paid: string }[]>`
      select user_id, amount_paid from tickets where id = ${ticketId}`;
    expect(ticket.user_id).toBeNull();
    expect(Number(ticket.amount_paid)).toBe(25);
    const [keptIntent] = await sql<{ user_id: string | null }[]>`
      select user_id from payment_intents where id = ${intent.id}`;
    expect(keptIntent.user_id).toBeNull();
    expect(await sql`select 1 from email_log where to_address = ${customer.email}`).toHaveLength(0);
    const [deletion] = await sql<{
      had_organization: boolean;
      had_paid_subscription: boolean;
    }[]>`select had_organization, had_paid_subscription from account_deletions
      where user_id = ${customer.id}`;
    expect(deletion.had_organization).toBe(false);
    expect(deletion.had_paid_subscription).toBe(true);
    const hash = createHash('sha256').update(customer.email).digest('hex');
    const [consent] = await sql<{ user_id: string | null; email_hash: string }[]>`
      select user_id, email_hash from account_consents where email_hash = ${hash} limit 1`;
    expect(consent?.user_id).toBeNull();
  });

  it('deletes an owner organization, queues and their bookings', async () => {
    const owner = await registerUser(`owner-cascade-${randomUUID()}@attndio.test`, {
      isOwner: true,
    });
    ids.userIds.push(owner.id);
    const orgId = await createOrg(owner.token, `org-cascade-${randomUUID()}`);
    ids.orgIds.push(orgId);
    const queue = await createQueue(orgId, owner.id, { name: 'cascade' });
    ids.queueIds.push(queue.id);
    const customer = await registerUser(`owner-cascade-customer-${randomUUID()}@attndio.test`);
    ids.userIds.push(customer.id);
    const booked = await post('/api/tickets/book', { queueId: queue.id }, customer.token);
    expect(booked.statusCode).toBe(200);

    const deleted = await post(
      '/api/account/delete',
      { password: 'testpass123', confirmation: owner.email },
      owner.token,
    );
    expect(deleted.statusCode, deleted.body).toBe(200);
    expect(await sql`select 1 from organizations where id = ${orgId}`).toHaveLength(0);
    expect(await sql`select 1 from queues where id = ${queue.id}`).toHaveLength(0);
    expect(await sql`select 1 from tickets where queue_id = ${queue.id}`).toHaveLength(0);
    const [audit] = await sql<{ had_organization: boolean }[]>`
      select had_organization from account_deletions where user_id = ${owner.id}`;
    expect(audit.had_organization).toBe(true);
  });

  it('refuses administrator self-deletion', async () => {
    const email = `admin-delete-${randomUUID()}@attndio.test`;
    const user = await createUser(email);
    ids.userIds.push(user.id);
    await sql`update profiles set is_admin = true where id = ${user.id}`;
    const token = await login(email);
    const response = await post(
      '/api/account/delete',
      { password: 'testpass123', confirmation: email },
      token,
    );
    expect(response.statusCode).toBe(403);
    expect(response.json().error).toBe('admin_account_requires_support');
  });
});
