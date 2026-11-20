/**
 * Cloudflare Pages Function: approximate region from the visitor's edge connection.
 *
 * Cloudflare attaches `request.cf` (country, city, region, latitude, longitude)
 * to every proxied request on all plans. Reading it costs no third-party call,
 * no API key and no quota — it replaces the previous per-domain-limited
 * ipwho.is lookup. The response is intentionally shaped close to that API so
 * the client keeps one parser.
 *
 * This file lives outside `src/` on purpose: Wrangler bundles `functions/`
 * separately from the Expo app, and nothing here may import app code.
 */

export type CfGeoProperties = {
  country?: string | null;
  city?: string | null;
  region?: string | null;
  latitude?: string | null;
  longitude?: string | null;
};

export type IpRegionPayload =
  | {
      success: true;
      countryCode: string;
      city: string;
      region: string;
      latitude: number | null;
      longitude: number | null;
    }
  | { success: false; reason: 'unavailable' };

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function coordinate(value: unknown, limit: number): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || Math.abs(parsed) > limit) return null;
  return Math.round(parsed * 100) / 100;
}

/** Pure mapping so the same rules are testable without a Workers runtime. */
export function regionFromCf(cf: CfGeoProperties | null | undefined): IpRegionPayload {
  const countryCode = text(cf?.country).toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode) || countryCode === 'XX') {
    return { success: false, reason: 'unavailable' };
  }
  return {
    success: true,
    countryCode,
    city: text(cf?.city),
    region: text(cf?.region),
    latitude: coordinate(cf?.latitude, 90),
    longitude: coordinate(cf?.longitude, 180),
  };
}

type CfRequest = Request & { cf?: CfGeoProperties };

export function onRequestGet(context: { request: CfRequest }): Response {
  return new Response(JSON.stringify(regionFromCf(context.request.cf)), {
    status: 200,
    headers: JSON_HEADERS,
  });
}
