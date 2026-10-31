import type { ISql } from 'postgres';

import { sql } from '../db';

type CachedVersion = { version: number; at: number };

/**
 * Small per-process cache for `profiles.token_version`. Auth runs on every
 * request; a 10-second cache keeps that from becoming an extra database round
 * trip per call. Password changes bump the row and invalidate the local cache
 * immediately; other backend instances may accept the old token for at most
 * this window. Tokens without a `ver` claim (issued before the feature) are
 * version 0.
 */
const TTL_MS = 10_000;
const cache = new Map<string, CachedVersion>();

/** Current version, or null when the profile no longer exists (deleted account). */
export async function currentTokenVersion(userId: string): Promise<number | null> {
  const cached = cache.get(userId);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.version;
  const [row] = await sql<{ token_version: number }[]>`
    select token_version from profiles where id = ${userId}`;
  if (!row) {
    cache.delete(userId);
    return null;
  }
  const version = Number(row.token_version ?? 0);
  cache.set(userId, { version, at: Date.now() });
  return version;
}

export async function bumpTokenVersion(userId: string, tx: ISql = sql): Promise<number> {
  const [row] = await tx<{ token_version: number }[]>`
    update profiles set token_version = token_version + 1, updated_at = now()
    where id = ${userId} returning token_version`;
  const version = Number(row?.token_version ?? 0);
  cache.set(userId, { version, at: Date.now() });
  return version;
}

export function invalidateTokenVersion(userId: string): void {
  cache.delete(userId);
}

/** Test helper: forget every cached version. */
export function resetTokenVersionCache(): void {
  cache.clear();
}
