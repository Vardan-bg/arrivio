const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;

const OBJECT_PUBLIC = '/storage/v1/object/public/';
const RENDER_PUBLIC = '/storage/v1/render/image/public/';

/** The OG card size: the Supabase render crop and the brand card asset match. */
export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;

/**
 * Cover box widths used by EntityCover. Keep them in one place so a new
 * surface cannot accidentally request the full-size original.
 */
export const COVER_VARIANT_WIDTH = {
  xs: 64,
  sm: 128,
  md: 256,
  lg: 1200,
} as const;
export type CoverVariantSize = keyof typeof COVER_VARIANT_WIDTH;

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
  return `${renderUrl}${sep}width=${OG_IMAGE_SIZE.width}&height=${OG_IMAGE_SIZE.height}&resize=cover`;
}

/** True when `ogImageUrl` actually resized the image (Supabase render endpoint),
 *  so the result is known to be exactly 1200x630. */
export function isOgSized(url: string): boolean {
  return url.includes(RENDER_PUBLIC);
}

/**
 * Build a delivery-sized cover URL from a stored public object.
 *
 * Uploads keep one reasonably large source; per-surface thumbnails are produced
 * on demand by Supabase Storage's image renderer (`render/image`). This works
 * for existing rows too and avoids maintaining a parallel thumbnail path for
 * every size. External covers and non-public/signed URLs are returned unchanged
 * so we never emit a broken image.
 */
export function coverImageUrl(
  url: string | null | undefined,
  width: CoverVariantSize | number,
  options: { height?: number; quality?: number; resize?: 'cover' | 'contain' } = {},
): string | null {
  if (!url) return null;
  const resolvedWidth = typeof width === 'number' ? width : COVER_VARIANT_WIDTH[width];
  const renderUrl = url.includes(RENDER_PUBLIC)
    ? url
    : url.includes(OBJECT_PUBLIC)
      ? url.replace(OBJECT_PUBLIC, RENDER_PUBLIC)
      : null;
  if (!renderUrl) return url;

  const [base, query = ''] = renderUrl.split('?');
  const params = new URLSearchParams(query);
  params.set('width', String(resolvedWidth));
  if (options.height) params.set('height', String(options.height));
  else params.delete('height');
  params.set('resize', options.resize ?? 'cover');
  params.set('quality', String(options.quality ?? 75));
  return `${base}?${params.toString()}`;
}
