import { apiFetch } from '@/lib/api-client';

export type GeocodeResult = {
  label: string;
  latitude: number;
  longitude: number;
  country: string | null;
  country_code: string | null;
  city: string | null;
  state_region: string | null;
  postcode: string | null;
};

/** Resolve a free-text address via the backend geocoder (Nominatim proxy). */
export async function geocodeAddress(query: string): Promise<GeocodeResult | null> {
  try {
    const { result } = await apiFetch<{ result: GeocodeResult }>('/api/geo/geocode', {
      method: 'POST',
      body: { query },
    });
    return result;
  } catch {
    return null;
  }
}
