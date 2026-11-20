import { Platform } from 'react-native';

import { normalizeBillingCountry } from '../../backend/src/shared/subscription-pricing';
import { COUNTRIES } from '@/lib/constants/countries';
import type { UserLocation } from '@/contexts/location';

/**
 * Same-origin on web (Cloudflare Pages serves `/geo/ip-region` as a Function).
 * Native builds have no page origin, so they use the deployed site URL.
 */
const ENDPOINT = '/geo/ip-region';

function endpointUrl(): string {
  if (Platform.OS === 'web') return ENDPOINT;
  const site = (process.env.EXPO_PUBLIC_SITE_URL ?? '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(site) ? `${site}${ENDPOINT}` : ENDPOINT;
}

function coordinate(value: unknown, limit: number): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || Math.abs(parsed) > limit) return null;
  return Math.round(parsed * 100) / 100;
}

/** Device calls its own origin; never send app tokens or retain the IP. */
export async function detectIpRegion(): Promise<UserLocation | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(endpointUrl(), {
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (data?.success !== true) return null;
    const countryCode = normalizeBillingCountry(data.countryCode);
    if (!countryCode) return null;
    return {
      country: COUNTRIES.find((country) => country.code === countryCode)?.name ?? countryCode,
      countryCode,
      city:
        typeof data.city === 'string' && data.city.trim()
          ? data.city
          : typeof data.region === 'string'
            ? data.region
            : '',
      latitude: coordinate(data.latitude, 90),
      longitude: coordinate(data.longitude, 180),
      source: 'ip',
      confirmed: false,
      detectedAt: Date.now(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
