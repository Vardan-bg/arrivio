import crypto from 'node:crypto';

import { config } from '../../config';
import { sql } from '../../db';
import { POLICY_VERSIONS, type PolicyKind } from '../../shared/legal';
import { emailHash, tokenHash } from '../auth-session';
import { OAuthError, type OAuthProfile, type OAuthProvider } from './providers';

/**
 * Account resolution for social sign-in, plus the short-lived state and
 * exchange codes that keep the round trip stateless and the session token out
 * of URLs.
 *
 * Linking rule: an existing account is only joined by a **verified** provider
 * email that the account itself already confirmed. An unverified provider
 * claim never takes over an existing account; it only creates a fresh one.
 */

export type LoginPlatform = 'web' | 'native';

export type LoginState = {
  provider: OAuthProvider;
  codeVerifier: string | null;
  nonce: string | null;
  redirectPath: string;
  platform: LoginPlatform;
  locale: string;
  termsVersion: string | null;
  privacyVersion: string | null;
  acceptedTerms: boolean;
};

export type LoginStateInput = {
  redirectPath: string;
  platform: LoginPlatform;
  locale: string;
  termsVersion: string | null;
  privacyVersion: string | null;
  acceptedTerms: boolean;
};

export async function createLoginState(
  provider: OAuthProvider,
  rawState: string,
  input: LoginStateInput,
  context: { codeVerifier: string | null; nonce: string | null },
): Promise<void> {
  const expiresAt = new Date(Date.now() + config.oauth.stateTtlSeconds * 1000);
  await sql.begin(async (tx) => {
    // Opportunistic cleanup; expired rows are useless and would accumulate.
    await tx`delete from oauth_login_states where expires_at < now() - interval '1 hour'`;
    await tx`delete from oauth_login_codes where expires_at < now() - interval '1 hour'`;
    await tx`
      insert into oauth_login_states (
        state_hash, provider, code_verifier, nonce, redirect_path, platform, locale,
        terms_version, privacy_version, accepted_terms, expires_at
      ) values (
        ${tokenHash(rawState)}, ${provider}, ${context.codeVerifier}, ${context.nonce},
        ${input.redirectPath}, ${input.platform}, ${input.locale},
        ${input.termsVersion}, ${input.privacyVersion}, ${input.acceptedTerms},
        ${expiresAt.toISOString()}
      )`;
  });
}

/** One-time: deleting the row is what makes a replayed callback fail. */
export async function consumeLoginState(rawState: string): Promise<LoginState | null> {
  if (!rawState) return null;
  const rows = await sql<LoginState[]>`
    delete from oauth_login_states
    where state_hash = ${tokenHash(rawState)} and expires_at > now()
    returning provider, code_verifier as "codeVerifier", nonce,
      coalesce(redirect_path, '/') as "redirectPath", platform, locale,
      terms_version as "termsVersion", privacy_version as "privacyVersion",
      accepted_terms as "acceptedTerms"`;
  const row = rows[0];
  if (!row) return null;
  return { ...row, platform: row.platform === 'native' ? 'native' : 'web' };
}

export type OAuthAccount = {
  userId: string;
  email: string | null;
  created: boolean;
};

export type ConsentVersions = {
  termsVersion: string | null;
  privacyVersion: string | null;
  acceptedTerms: boolean;
  locale: string;
};

function assertCreationConsent(consent: ConsentVersions): void {
  // Same contract as password signup: the person must have ticked the consent
  // box, and the client must state the policy versions it displayed. A stale
  // client or an unchecked box creates nothing and can update/retry.
  if (!consent.acceptedTerms) {
    throw new OAuthError('terms_required');
  }
  if (
    !consent.termsVersion ||
    !consent.privacyVersion ||
    consent.termsVersion !== POLICY_VERSIONS.terms ||
    consent.privacyVersion !== POLICY_VERSIONS.privacy
  ) {
    throw new OAuthError('terms_version_mismatch');
  }
}

function consentEmailHash(provider: OAuthProvider, profile: OAuthProfile): string {
  if (profile.email) return emailHash(profile.email);
  // Telegram-only accounts have no mailbox; keep a stable one-way identifier
  // for the consent audit instead of storing the provider id in clear.
  return emailHash(`oauth:${provider}:${profile.providerUserId}`);
}

export async function resolveOAuthAccount(
  provider: OAuthProvider,
  profile: OAuthProfile,
  consent: ConsentVersions,
): Promise<OAuthAccount> {
  const lockKey = `oauth:${provider}:${profile.providerUserId}`;
  return sql.begin(async (tx) => {
    // Two parallel callbacks for the same identity must not create two users.
    await tx`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

    const [identity] = await tx<{ userId: string }[]>`
      select user_id as "userId" from auth_oauth_identities
      where provider = ${provider} and provider_user_id = ${profile.providerUserId}`;
    if (identity) {
      await tx`
        update auth_oauth_identities set
          last_sign_in_at = now(),
          email = coalesce(${profile.email}, email),
          email_verified = ${profile.emailVerified},
          display_name = coalesce(${profile.displayName}, display_name),
          avatar_url = coalesce(${profile.avatarUrl}, avatar_url)
        where provider = ${provider} and provider_user_id = ${profile.providerUserId}`;
      const [account] = await tx<{ email: string | null }[]>`
        select email from auth.users where id = ${identity.userId}`;
      return { userId: identity.userId, email: account?.email ?? null, created: false };
    }

    if (profile.email) {
      const [match] = await tx<{ id: string; email: string | null; email_confirmed_at: string | null }[]>`
        select id, email, email_confirmed_at::text as email_confirmed_at
        from auth.users
        where lower(email) = ${profile.email} and deleted_at is null`;
      if (match) {
        if (!profile.emailVerified || !match.email_confirmed_at) {
          // Never let an unverified claim join, or take over, an existing
          // mailbox. The person signs in with the method that owns it.
          throw new OAuthError('email_conflict');
        }
        await tx`
          insert into auth_oauth_identities (
            user_id, provider, provider_user_id, email, email_verified,
            display_name, avatar_url, locale
          ) values (
            ${match.id}, ${provider}, ${profile.providerUserId}, ${profile.email},
            ${profile.emailVerified}, ${profile.displayName}, ${profile.avatarUrl},
            ${profile.locale}
          )`;
        await tx`
          update profiles set
            first_name = coalesce(first_name, ${profile.firstName}),
            last_name = coalesce(last_name, ${profile.lastName}),
            avatar_url = coalesce(avatar_url, ${profile.avatarUrl}),
            updated_at = now()
          where id = ${match.id}`;
        return { userId: match.id, email: match.email, created: false };
      }
    }

    assertCreationConsent(consent);
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    // `handle_new_user` copies raw_user_meta_data names and the email into the
    // profile row; the subscription and org triggers run from that insert.
    await tx`
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, confirmation_token, recovery_token, email_change,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        is_sso_user, is_anonymous
      ) values (
        '00000000-0000-0000-0000-000000000000', ${userId}, 'authenticated', 'authenticated',
        ${profile.email}, null,
        ${profile.emailVerified ? now : null}, '', '', '',
        ${tx.json({ provider, providers: [provider] } as never)},
        ${tx.json({
          first_name: profile.firstName,
          last_name: profile.lastName,
        } as never)},
        ${now}, ${now}, false, false
      )`;
    await tx`
      update profiles set
        avatar_url = coalesce(${profile.avatarUrl}, avatar_url),
        locale = ${consent.locale},
        updated_at = now()
      where id = ${userId}`;
    const hashValue = consentEmailHash(provider, profile);
    for (const kind of Object.keys(POLICY_VERSIONS) as PolicyKind[]) {
      await tx`
        insert into account_consents (user_id, email_hash, kind, version, context)
        values (${userId}, ${hashValue}, ${kind}, ${POLICY_VERSIONS[kind]}, 'signup')`;
    }
    await tx`
      insert into auth_oauth_identities (
        user_id, provider, provider_user_id, email, email_verified,
        display_name, avatar_url, locale
      ) values (
        ${userId}, ${provider}, ${profile.providerUserId}, ${profile.email},
        ${profile.emailVerified}, ${profile.displayName}, ${profile.avatarUrl},
        ${profile.locale}
      )`;
    return { userId, email: profile.email, created: true };
  });
}

export type LoginCode = {
  userId: string;
  redirectPath: string;
  platform: LoginPlatform;
  locale: string;
};

export async function issueLoginCode(
  userId: string,
  meta: { redirectPath: string; platform: LoginPlatform; locale: string },
): Promise<string> {
  const raw = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + config.oauth.loginCodeTtlSeconds * 1000);
  await sql`
    insert into oauth_login_codes (code_hash, user_id, redirect_path, platform, locale, expires_at)
    values (${tokenHash(raw)}, ${userId}, ${meta.redirectPath}, ${meta.platform},
      ${meta.locale}, ${expiresAt.toISOString()})`;
  return raw;
}

/** One-time: marks the row used in the same statement that returns it. */
export async function consumeLoginCode(rawCode: string): Promise<LoginCode | null> {
  if (!rawCode) return null;
  const rows = await sql<LoginCode[]>`
    update oauth_login_codes set used_at = now()
    where code_hash = ${tokenHash(rawCode)} and used_at is null and expires_at > now()
    returning user_id as "userId", coalesce(redirect_path, '/') as "redirectPath",
      platform, locale`;
  const row = rows[0];
  if (!row) return null;
  return { ...row, platform: row.platform === 'native' ? 'native' : 'web' };
}
