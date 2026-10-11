const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;

const OBJECT_PUBLIC = '/storage/v1/object/public/';
const RENDER_PUBLIC = '/storage/v1/render/image/public/';

/**
 * Build an Open Graph sized image URL (1200x630) from a stored public object.
 * Uses Supabase Storage image transformations (`render/image`), which crop/scale
 * server-side and are CDN-cached. Non-storage URLs (or missing env) are returned
 * unchanged so we never emit a broken image.
 */
export function ogImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (!SUPABASE_URL || !url.includes(OBJECT_PUBLIC)) return url;
  const renderUrl = url.replace(OBJECT_PUBLIC, RENDER_PUBLIC);
  const sep = renderUrl.includes('?') ? '&' : '?';
  return `${renderUrl}${sep}width=1200&height=630&resize=cover`;
}

/** True when `ogImageUrl` actually resized the image (Supabase render endpoint),
 *  so the result is known to be exactly 1200x630. */
export function isOgSized(url: string): boolean {
  return url.includes(RENDER_PUBLIC);
}
