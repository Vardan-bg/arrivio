import { config } from '../config';

/**
 * Storage rows keep the full public URL returned by the uploader, so data
 * imported from a dev/staging project can retain that project's origin. Point
 * `/storage/v1/object/...` URLs at this deployment's Supabase URL before they
 * leave the backend; leave external images untouched. Query strings (signed
 * URLs) are preserved.
 */
export function normalizeStorageUrl(
  value: string | null | undefined,
  supabaseUrl: string = config.supabaseUrl,
): string | null {
  if (!value) return value ?? null;
  if (!supabaseUrl) return value;
  const base = supabaseUrl.replace(/\/$/, '');
  const expanded = value.startsWith('/storage/')
    ? `${base}${value}`
    : value.replace(/^(?:https?:)?\/\/[^/]+(\/storage\/v1\/(?:object|render)\/)/, `${base}$1`);
  return expanded.replace(/^http:\/\//, 'https://');
}
