/**
 * Storage URLs are stored as absolute public URLs in entity rows
 * (`queues.cover_image_url`). Data copied from a dev/staging project keeps that
 * project's origin, which breaks images after a move to production and can bake
 * a localhost/Tailscale host into a deployable artifact.
 *
 * Rewrite only `/storage/v1/object/...` URLs to the configured Supabase origin;
 * external images (and non-storage links) are returned unchanged. Query strings
 * (signed URLs) are preserved.
 */
import { SUPABASE_URL } from '@/lib/supabase-url';

export function normalizeStorageUrl(
  value: string | null | undefined,
  supabaseUrl: string | undefined = SUPABASE_URL,
): string | null {
  if (!value) return value ?? null;
  if (!supabaseUrl) return value;
  const base = supabaseUrl.replace(/\/$/, '');
  if (value.startsWith('/storage/')) return `${base}${value}`;
  // Leave non-storage URLs (including external http covers) untouched; only
  // move a storage path to the configured project, keeping that project's
  // protocol.
  if (!/^https?:\/\/[^/]+\/storage\/v1\/(?:object|render)\//i.test(value)) return value;
  return value.replace(
    /^(?:https?:)?\/\/[^/]+(\/storage\/v1\/(?:object|render)\/)/i,
    `${base}$1`,
  );
}
