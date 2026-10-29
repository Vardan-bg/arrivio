import { COUNTRIES } from '@/lib/constants/countries';
import { normalizeBillingCountry } from '../../backend/src/shared/subscription-pricing';
import type { UserLocation } from '@/contexts/location';

/** The display fallback (Yerevan) is never evidence of a chosen region. */
export function selectedRegion(location: UserLocation) {
  if (location.source === 'default') return null;
  if (location.source === 'ip' && location.confirmed !== true) return null;
  const countryCode =
    normalizeBillingCountry(location.countryCode) ??
    COUNTRIES.find((country) => country.name.toLowerCase() === location.country.toLowerCase())
      ?.code;
  if (!countryCode) return null;
  return {
    countryCode,
    city: location.city.trim() || null,
    source: location.source,
    confirmed: true as const,
  };
}
