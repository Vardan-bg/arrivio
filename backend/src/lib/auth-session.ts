import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';

import { config } from '../config';
import { sql } from '../db';

/**
 * Session token + account helpers shared by every sign-in path (password and
 * the social providers). The app issues its own HS256 tokens; keeping the
 * minting in one place means a provider sign-in cannot drift from the password
 * sign-in contract (`aud`, `role`, `ver`).
 */

export const AUTH_AUD = 'authenticated';
export const AUTH_ROLE = 'authenticated';
export const TOKEN_TTL_SECONDS = 7 * 24 * 3600;

export type AuthUser = {
  id: string;
  email: string | null;
};

export type Profile = {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  /** Stored UI locale; drives localized email and the new-device UI language. */
  locale: string;
  is_queue_owner: boolean;
  is_operator: boolean;
  is_admin: boolean;
  is_reviewer: boolean;
  token_version: number;
  /** False for accounts created through a social provider: they have no
   *  password to compare, so password re-authentication is impossible. */
  has_password: boolean;
};

export function signToken(app: FastifyInstance, userId: string, tokenVersion = 0): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      aud: AUTH_AUD,
      role: AUTH_ROLE,
      ver: tokenVersion,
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

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Minimal deliverability check: one `@`, a non-empty local part, and a domain
 * with at least one dot. Passwords and reset mail are useless otherwise, and a
 * typo must fail at signup rather than strand the account.
 */
export function isValidEmail(email: string): boolean {
  const value = normalizeEmail(email);
  if (!value || value.length > 254) return false;
  const [local, domain] = value.split('@');
  if (!local || local.length > 64 || !domain) return false;
  if (value.split('@').length !== 2) return false;
  return /^[^\s@.]+(?:\.[^\s@.]+)+$/.test(domain);
}

export function emailHash(email: string): string {
  return crypto.createHash('sha256').update(normalizeEmail(email)).digest('hex');
}

export function tokenHash(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function getProfile(userId: string): Promise<Profile | null> {
  const rows = await sql<Profile[]>`
    select p.id, p.email, p.first_name, p.last_name, p.locale,
      p.is_queue_owner, p.is_operator, p.is_admin, p.is_reviewer, p.token_version,
      (u.encrypted_password is not null) as has_password
    from profiles p
    left join auth.users u on u.id = p.id
    where p.id = ${userId}`;
  return rows[0] ?? null;
}
