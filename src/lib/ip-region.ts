import { normalizeBillingCountry } from '../../backend/src/shared/subscription-pricing';
import type { UserLocation } from '@/contexts/location';

/** Browser/device calls for its own IP; never send app tokens or retain the IP. */
export async function detectIpRegion(): Promise<UserLocation | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(
      'https://ipwho.is/?fields=success,country,country_code,city,region,latitude,longitude',
      {
        signal: controller.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      },
    );
    if (!response.ok) return null;
    const data = await response.json();
    const countryCode = normalizeBillingCountry(data.country_code);
    if (data.success !== true || !countryCode) return null;
    const coordinate = (value: unknown, limit: number) =>
      typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit
        ? Math.round(value * 100) / 100
        : null;
    return {
      country: typeof data.country === 'string' ? data.country : countryCode,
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
