import type { FastifyInstance, FastifyRequest } from 'fastify';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

import { config } from '../config';
import { sql } from '../db';
import {
  emailHash,
  getProfile,
  isValidEmail,
  normalizeEmail,
  signToken,
  tokenHash,
  type AuthUser,
  type Profile,
} from '../lib/auth-session';
import {
  accountDeletedEmail,
  passwordChangedEmail,
  passwordResetEmail,
  sendMail,
} from '../lib/email';
import { passwordHashRounds } from '../lib/password';
import { consumeRateLimit, sendRateLimited } from '../lib/rate-limit';
import { bumpTokenVersion, invalidateTokenVersion } from '../lib/session-version';
import { syncSubscriptionPromotions } from '../lib/subscription-promo';
import { POLICY_VERSIONS, type PolicyKind } from '../shared/legal';

/** Failed-login audit without the password, token or raw email address. */
function logLoginFailure(
  request: FastifyRequest,
  email: string,
  reason: 'unknown_account' | 'bad_password',
): void {
  request.log.warn(
    { event: 'auth.login_failed', reason, emailHash: emailHash(email), ip: request.ip },
    'login failed',
  );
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
      const ipLimit = consumeRateLimit(`login:ip:${request.ip}`, 50, 15 * 60_000);
      if (!ipLimit.ok) return sendRateLimited(reply, ipLimit.retryAfter);
      const emailLimit = consumeRateLimit(`login:email:${email}`, 20, 15 * 60_000);
      if (!emailLimit.ok) return sendRateLimited(reply, emailLimit.retryAfter);
      const rows = await sql<(AuthUser & { encrypted_password: string })[]>`
        select id, email, encrypted_password from auth.users
        where email = ${email} and deleted_at is null`;
      const row = rows[0];
      if (!row || !row.encrypted_password) {
        logLoginFailure(request, email, 'unknown_account');
        return reply.code(401).send({ error: 'invalid_credentials' });
      }
      const ok = await bcrypt.compare(password, row.encrypted_password);
      if (!ok) {
        logLoginFailure(request, email, 'bad_password');
        return reply.code(401).send({ error: 'invalid_credentials' });
      }
      await sql`update auth.users set last_sign_in_at = now() where id = ${row.id}`;
      const profile = await getProfile(row.id);
      await syncPromo(request, row.id, profile);
      return {
        token: signToken(app, row.id, profile?.token_version ?? 0),
        user: { id: row.id, email: row.email },
        profile,
      };
    },
  );

  app.post<{
    Body: {
      email?: string;
      password?: string;
      firstName?: string;
      lastName?: string;
      isOwner?: boolean;
      isOperator?: boolean;
      acceptedTerms?: boolean;
      termsVersion?: string;
      privacyVersion?: string;
      locale?: string;
    };
  }>('/api/auth/signup', async (request, reply) => {
    const email = normalizeEmail(request.body?.email ?? '');
    const password = request.body?.password ?? '';
    const firstName = request.body?.firstName ?? null;
    const lastName = request.body?.lastName ?? null;
    const isOwner = request.body?.isOwner ?? false;
    const isOperator = request.body?.isOperator ?? false;
    // The client's UI language becomes the account's stored locale so a new
    // device and reminder/confirmation email do not silently fall back to
    // English. An unknown code is ignored rather than failing registration.
    const requestedLocale =
      typeof request.body?.locale === 'string' ? request.body.locale.trim() : '';
    if (!email || !password) {
      return reply.code(400).send({ error: 'email_and_password_required' });
    }
    if (!isValidEmail(email)) {
      return reply.code(400).send({ error: 'invalid_email' });
    }
    if (password.length < 6) {
      return reply.code(400).send({ error: 'password_too_short' });
    }
    const ipLimit = consumeRateLimit(`signup:ip:${request.ip}`, 10, 60 * 60_000);
    if (!ipLimit.ok) return sendRateLimited(reply, ipLimit.retryAfter);
    const emailLimit = consumeRateLimit(`signup:email:${email}`, 5, 60 * 60_000);
    if (!emailLimit.ok) return sendRateLimited(reply, emailLimit.retryAfter);
    // Registration consent is explicit and versioned. A missing or stale
    // version means the client rendered an older policy: refuse rather than
    // record consent the person never saw.
    if (request.body?.acceptedTerms !== true) {
      return reply.code(400).send({ error: 'terms_required' });
    }
    if (
      request.body?.termsVersion !== POLICY_VERSIONS.terms ||
      request.body?.privacyVersion !== POLICY_VERSIONS.privacy
    ) {
      return reply.code(400).send({ error: 'terms_version_mismatch' });
    }
    const existing = await sql<{ id: string }[]>`
      select id from auth.users where email = ${email}`;
    if (existing[0]) {
      return reply.code(409).send({ error: 'email_taken' });
    }
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    const hash = await bcrypt.hash(password, passwordHashRounds(process.env.NODE_ENV));
    // The `profiles_create_org` trigger creates the account's organization as
    // soon as the profile row is marked as a queue owner. User, profile flags,
    // and the consent audit commit together or not at all.
    await sql.begin(async (tx) => {
      await tx`
        insert into auth.users (
          instance_id, id, aud, role, email, encrypted_password,
          email_confirmed_at, confirmation_token, recovery_token, email_change,
          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
          is_sso_user, is_anonymous
        ) values (
          '00000000-0000-0000-0000-000000000000', ${userId}, 'authenticated', 'authenticated', ${email}, ${hash},
          ${now}, '', '', '',
          '{"provider":"email","providers":["email"]}',
          ${tx.json({ first_name: firstName, last_name: lastName } as never)},
          ${now}, ${now}, false, false
        )`;
      if (requestedLocale) {
        const [language] = await tx<{ code: string }[]>`
          select code from languages where code = ${requestedLocale}`;
        if (language) {
          await tx`
            update profiles set locale = ${language.code}, updated_at = now()
            where id = ${userId}`;
        }
      }
      if (isOwner || isOperator) {
        await tx`
          update profiles set is_queue_owner = ${isOwner}, is_operator = ${isOperator}
          where id = ${userId}`;
      }
      const hashValue = emailHash(email);
      for (const kind of Object.keys(POLICY_VERSIONS) as PolicyKind[]) {
        await tx`
          insert into account_consents (user_id, email_hash, kind, version, context)
          values (${userId}, ${hashValue}, ${kind}, ${POLICY_VERSIONS[kind]}, 'signup')`;
      }
    });
    const profile = await getProfile(userId);
    await syncPromo(request, userId, profile);
    return {
      token: signToken(app, userId, profile?.token_version ?? 0),
      user: { id: userId, email },
      profile,
    };
  });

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
    const ipLimit = consumeRateLimit(`email-exists:ip:${request.ip}`, 30, 60_000);
    if (!ipLimit.ok) return sendRateLimited(reply, ipLimit.retryAfter);
    const rows = await sql<{ id: string }[]>`
      select id from auth.users where email = ${email} and deleted_at is null`;
    return { exists: rows.length > 0 };
  });

  /**
   * Request a password-reset link. Always answers 200 for a well-formed
   * address, whether or not the account exists, so the endpoint cannot be used
   * to enumerate accounts. The raw token exists only in the email.
   */
  app.post<{ Body: { email?: string } }>(
    '/api/auth/password-reset/request',
    async (request, reply) => {
      const email = normalizeEmail(request.body?.email ?? '');
      if (!email) return reply.code(400).send({ error: 'email_required' });
      const ipLimit = consumeRateLimit(`reset-request:ip:${request.ip}`, 5, 60 * 60_000);
      if (!ipLimit.ok) return sendRateLimited(reply, ipLimit.retryAfter);
      const emailLimit = consumeRateLimit(`reset-request:email:${email}`, 3, 60 * 60_000);
      if (!emailLimit.ok) return sendRateLimited(reply, emailLimit.retryAfter);

      const [user] = await sql<
        { id: string; email: string; locale: string | null; deleted_at: string | null }[]
      >`select u.id, u.email, p.locale, u.deleted_at::text as deleted_at
        from auth.users u left join profiles p on p.id = u.id
        where u.email = ${email}`;
      if (!user || user.deleted_at) return { ok: true };

      // One mail per minute per account; still return the same generic answer.
      const [recent] = await sql<{ recent: boolean }[]>`
        select exists(
          select 1 from password_reset_tokens
          where user_id = ${user.id} and created_at > now() - interval '60 seconds'
        ) as recent`;
      if (recent?.recent) return { ok: true };

      const rawToken = crypto.randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + 60 * 60_000);
      await sql.begin(async (tx) => {
        // A new request invalidates every earlier unused link.
        await tx`update password_reset_tokens set used_at = now()
          where user_id = ${user.id} and used_at is null`;
        await tx`insert into password_reset_tokens (user_id, token_hash, expires_at)
          values (${user.id}, ${tokenHash(rawToken)}, ${expiresAt.toISOString()})`;
      });

      const locale = user.locale || 'en';
      const resetUrl = `${config.appWebUrl}/${encodeURIComponent(locale)}/reset-password?token=${encodeURIComponent(rawToken)}`;
      await sendMail({
        ...passwordResetEmail({ to: user.email, locale, resetUrl }),
        kind: 'password_reset',
      });
      return { ok: true };
    },
  );

  /** Consume a single-use reset token and set the new password. */
  app.post<{ Body: { token?: string; password?: string } }>(
    '/api/auth/password-reset/confirm',
    async (request, reply) => {
      const rawToken = typeof request.body?.token === 'string' ? request.body.token.trim() : '';
      const password = request.body?.password ?? '';
      if (!rawToken) return reply.code(400).send({ error: 'invalid_token' });
      if (password.length < 6) {
        return reply.code(400).send({ error: 'password_too_short' });
      }
      const ipLimit = consumeRateLimit(`reset-confirm:ip:${request.ip}`, 10, 60 * 60_000);
      if (!ipLimit.ok) return sendRateLimited(reply, ipLimit.retryAfter);
      const outcome = await sql.begin(async (tx) => {
        const [row] = await tx<
          {
            id: string;
            user_id: string;
            expires_at: string;
            used_at: string | null;
            email: string;
            locale: string | null;
            deleted_at: string | null;
          }[]
        >`select t.id, t.user_id, t.expires_at::text as expires_at, t.used_at::text as used_at,
            u.email, p.locale, u.deleted_at::text as deleted_at
          from password_reset_tokens t
          join auth.users u on u.id = t.user_id
          left join profiles p on p.id = t.user_id
          where t.token_hash = ${tokenHash(rawToken)}
          for update of t`;
        if (
          !row ||
          row.deleted_at ||
          row.used_at ||
          new Date(row.expires_at).getTime() <= Date.now()
        ) {
          return { error: 'invalid_token' as const };
        }
        // Hash only after the token is known to be valid; invalid tokens must
        // not burn bcrypt CPU.
        const hash = await bcrypt.hash(password, passwordHashRounds(process.env.NODE_ENV));
        await tx`update auth.users set encrypted_password = ${hash}, updated_at = now()
          where id = ${row.user_id} and deleted_at is null`;
        await tx`update password_reset_tokens set used_at = now()
          where user_id = ${row.user_id} and used_at is null`;
        const version = await bumpTokenVersion(row.user_id, tx);
        return {
          userId: row.user_id,
          email: row.email,
          locale: row.locale,
          version,
        };
      });
      if ('error' in outcome) return reply.code(400).send({ error: outcome.error });
      await sendMail({
        ...passwordChangedEmail({ to: outcome.email, locale: outcome.locale }),
        kind: 'password_changed',
      });
      return { ok: true };
    },
  );

  /** Change a password while signed in; returns a fresh token. */
  app.post<{ Body: { currentPassword?: string; newPassword?: string } }>(
    '/api/auth/password/change',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const current = request.body?.currentPassword ?? '';
      const next = request.body?.newPassword ?? '';
      if (!current || !next) return reply.code(400).send({ error: 'password_required' });
      if (next.length < 6) {
        return reply.code(400).send({ error: 'password_too_short' });
      }
      if (next === current) {
        return reply.code(400).send({ error: 'password_unchanged' });
      }
      const userLimit = consumeRateLimit(`password-change:user:${request.userId}`, 10, 60 * 60_000);
      if (!userLimit.ok) return sendRateLimited(reply, userLimit.retryAfter);
      const [user] = await sql<{ email: string; encrypted_password: string | null; locale: string | null }[]>`
        select u.email, u.encrypted_password, p.locale
        from auth.users u left join profiles p on p.id = u.id
        where u.id = ${request.userId} and u.deleted_at is null`;
      if (!user?.encrypted_password) {
        return reply.code(401).send({ error: 'invalid_credentials' });
      }
      const ok = await bcrypt.compare(current, user.encrypted_password);
      if (!ok) return reply.code(401).send({ error: 'invalid_credentials' });
      const hash = await bcrypt.hash(next, passwordHashRounds(process.env.NODE_ENV));
      const version = await sql.begin(async (tx) => {
        await tx`update auth.users set encrypted_password = ${hash}, updated_at = now()
          where id = ${request.userId}`;
        await tx`update password_reset_tokens set used_at = now()
          where user_id = ${request.userId} and used_at is null`;
        return bumpTokenVersion(request.userId, tx);
      });
      await sendMail({
        ...passwordChangedEmail({ to: user.email, locale: user.locale }),
        kind: 'password_changed',
      });
      return { token: signToken(app, request.userId, version) };
    },
  );

  /**
   * Self-service account deletion (App Store requirement). Re-authentication is
   * required; the typed confirmation must equal the account email. Financial
   * rows bought by this account in other organizations survive with a null
   * user reference. An owner's organization and its queues are deleted, which
   * also deletes bookings made in those queues — the UI and policies say so.
   */
  app.post<{ Body: { password?: string; confirmation?: string } }>(
    '/api/account/delete',
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const password = request.body?.password ?? '';
      const confirmation = request.body?.confirmation?.trim().toLowerCase() ?? '';
      const limit = consumeRateLimit(`delete:user:${request.userId}`, 5, 60 * 60_000);
      if (!limit.ok) return sendRateLimited(reply, limit.retryAfter);
      const [account] = await sql<
        {
          id: string;
          email: string | null;
          encrypted_password: string | null;
          locale: string | null;
          is_admin: boolean;
          is_reviewer: boolean;
          had_organization: boolean;
          had_paid_subscription: boolean;
        }[]
      >`select u.id, u.email, u.encrypted_password, p.locale, p.is_admin, p.is_reviewer,
          exists(select 1 from organizations o where o.owner_id = u.id) as had_organization,
          exists(
            select 1 from account_subscriptions s
            where s.owner_id = u.id
              and s.plan_id not in ('free', 'consumer_free')
              and (s.expires_at is null or s.expires_at > now())
          ) as had_paid_subscription
        from auth.users u left join profiles p on p.id = u.id
        where u.id = ${request.userId} and u.deleted_at is null`;
      if (!account) {
        return reply.code(404).send({ error: 'account_not_found' });
      }
      if (account.is_admin || account.is_reviewer) {
        return reply.code(403).send({ error: 'admin_account_requires_support' });
      }
      // Telegram-only accounts have no email to type. They confirm with the
      // literal word instead; the client shows the same instruction.
      const expectedConfirmation = account.email ? normalizeEmail(account.email) : 'delete';
      if (confirmation !== expectedConfirmation) {
        return reply.code(400).send({ error: 'confirmation_mismatch' });
      }
      // Accounts created through a social provider have no password. Typed
      // email confirmation stays required (App Store rule), but there is no
      // password to compare — requiring one would make those accounts
      // undeletable.
      if (account.encrypted_password) {
        if (!password) return reply.code(400).send({ error: 'password_required' });
        const ok = await bcrypt.compare(password, account.encrypted_password);
        if (!ok) return reply.code(401).send({ error: 'invalid_credentials' });
      }

      const hashValue = account.email
        ? emailHash(account.email)
        : tokenHash(`account:${account.id}`);
      await sql.begin(async (tx) => {
        await tx`select id from profiles where id = ${request.userId} for update`;
        await tx`insert into account_deletions
          (user_id, email_hash, had_organization, had_paid_subscription)
          values (${request.userId}, ${hashValue}, ${account.had_organization},
            ${account.had_paid_subscription})`;
        // A pending checkout must not finalize against a deleted account.
        await tx`update payment_intents set status = 'failed', error = 'account_deleted',
          updated_at = now()
          where user_id = ${request.userId}
            and status in ('pending', 'processing', 'authorized')`;
        await tx`update subscription_discount_redemptions set status = 'released'
          where owner_id = ${request.userId} and status = 'reserved'`;
        // The deletion itself is the privacy action: do not keep the mailbox in
        // the send log. Consent audit rows keep only the one-way hash.
        if (account.email) {
          await tx`delete from email_log where to_address = ${normalizeEmail(account.email)}`;
        }
        await tx`delete from auth.users where id = ${request.userId}`;
      });
      // The profile is gone, but a cached version could otherwise keep the old
      // token valid for one cache TTL.
      invalidateTokenVersion(request.userId);
      if (account.email) {
        await sendMail({
          ...accountDeletedEmail({
            to: account.email,
            locale: account.locale,
            hadPaidSubscription: account.had_paid_subscription,
          }),
          kind: 'account_deleted',
        });
      }
      return { deleted: true };
    },
  );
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
