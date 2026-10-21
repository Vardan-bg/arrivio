import type { FastifyInstance, FastifyRequest } from 'fastify';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

import { config } from '../config';
import { sql } from '../db';
import { passwordHashRounds } from '../lib/password';
import { syncSubscriptionPromotions } from '../lib/subscription-promo';

const AUTH_AUD = 'authenticated';
const AUTH_ROLE = 'authenticated';
const TOKEN_TTL_SECONDS = 7 * 24 * 3600;

type AuthUser = {
 id: string;
 email: string;
};

type Profile = {
 id: string;
 email: string | null;
 first_name: string | null;
 last_name: string | null;
  is_queue_owner: boolean;
  is_operator: boolean;
  is_admin: boolean;
  is_reviewer: boolean;
};

function signToken(app: FastifyInstance, userId: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      aud: AUTH_AUD,
      role: AUTH_ROLE,
      iat: now,
      exp: now + TOKEN_TTL_SECONDS,
    }),
  ).toString('base64url');
  const signature = crypto
    .createHmac('sha256', config.authJwtSecret || config.supabaseJwtSecret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const authRoutes = async (app: FastifyInstance) => {
  app.post<{ Body: { email?: string; password?: string } }>(
    '/api/auth/login',
    async (request, reply) => {
      const email = normalizeEmail(request.body?.email ?? '');
      const password = request.body?.password ?? '';
      if (!email || !password) {
        return reply.code(400).send({ error: 'invalid_credentials' });
      }
      const rows = await sql<(AuthUser & { encrypted_password: string })[]>`
        select id, email, encrypted_password from auth.users
        where email = ${email} and deleted_at is null`;
      const row = rows[0];
      if (!row || !row.encrypted_password) {
        return reply.code(401).send({ error: 'invalid_credentials' });
      }
      const ok = await bcrypt.compare(password, row.encrypted_password);
      if (!ok) {
        return reply.code(401).send({ error: 'invalid_credentials' });
      }
      await sql`update auth.users set last_sign_in_at = now() where id = ${row.id}`;
      const profile = await getProfile(row.id);
      await syncPromo(request, row.id, profile);
      return { token: signToken(app, row.id), user: { id: row.id, email: row.email }, profile };
    },
  );

  app.post<{ Body: { email?: string; password?: string; firstName?: string; lastName?: string; isOwner?: boolean; isOperator?: boolean } }>(
    '/api/auth/signup',
    async (request, reply) => {
      const email = normalizeEmail(request.body?.email ?? '');
      const password = request.body?.password ?? '';
      const firstName = request.body?.firstName ?? null;
      const lastName = request.body?.lastName ?? null;
      const isOwner = request.body?.isOwner ?? false;
      const isOperator = request.body?.isOperator ?? false;
      if (!email || !password) {
        return reply.code(400).send({ error: 'email_and_password_required' });
      }
      if (password.length < 6) {
        return reply.code(400).send({ error: 'password_too_short' });
      }
      const existing = await sql<{ id: string }[]>`
        select id from auth.users where email = ${email}`;
      if (existing[0]) {
        return reply.code(409).send({ error: 'email_taken' });
      }
      const userId = crypto.randomUUID();
      const now = new Date().toISOString();
      const hash = await bcrypt.hash(password, passwordHashRounds(process.env.NODE_ENV));
      // The `profiles_create_org` trigger creates the account's organization
      // as soon as the profile row is marked as a queue owner.
      await sql`
        insert into auth.users (
          instance_id, id, aud, role, email, encrypted_password,
          email_confirmed_at, confirmation_token, recovery_token, email_change,
          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
          is_sso_user, is_anonymous
        ) values (
          '00000000-0000-0000-0000-000000000000', ${userId}, 'authenticated', 'authenticated', ${email}, ${hash},
          ${now}, '', '', '',
          '{"provider":"email","providers":["email"]}',
          ${JSON.stringify({ first_name: firstName, last_name: lastName })},
          ${now}, ${now}, false, false
        )`;
      if (isOwner || isOperator) {
        await sql`
          update profiles set is_queue_owner = ${isOwner}, is_operator = ${isOperator}
          where id = ${userId}`;
      }
      const profile = await getProfile(userId);
      await syncPromo(request, userId, profile);
      return {
        token: signToken(app, userId),
        user: { id: userId, email },
        profile,
      };
    },
  );

  app.get('/api/auth/me', { preHandler: app.requireAuth }, async (request, reply) => {
    const profile = await getProfile(request.userId);
    if (!profile) {
      return reply.code(404).send({ error: 'profile_not_found' });
    }
    await syncPromo(request, request.userId, profile);
    return { user: { id: request.userId, email: profile.email }, profile };
  });

  app.post<{ Body: { email?: string } }>('/api/auth/email-exists', async (request, reply) => {
    const email = normalizeEmail(request.body?.email ?? '');
    if (!email) {
      return reply.code(400).send({ error: 'email_required' });
    }
    const rows = await sql<{ id: string }[]>`
      select id from auth.users where email = ${email} and deleted_at is null`;
    return { exists: rows.length > 0 };
  });
};

/**
 * Start/advance the delayed welcome gift on every app-entry path (login,
 * signup, session restore). Never fails authentication: the gift is a
 * convenience, and a transient error must not lock the account out.
 */
async function syncPromo(
  request: FastifyRequest,
  userId: string,
  profile: Profile | null,
): Promise<void> {
  try {
    await syncSubscriptionPromotions(userId, profile?.is_queue_owner ?? false);
  } catch (err) {
    request.log.warn({ err }, 'subscription promo sync failed');
  }
}

async function getProfile(userId: string): Promise<Profile | null> {
  const rows = await sql<Profile[]>`
    select id, email, first_name, last_name, is_queue_owner, is_operator, is_admin, is_reviewer
    from profiles where id = ${userId}`;
  return rows[0] ?? null;
}
