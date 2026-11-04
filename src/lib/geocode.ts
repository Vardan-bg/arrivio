import { apiFetch } from '@/lib/api-client';

export type GeoAddress = {
  address: string;
  city: string;
  postcode: string;
  stateRegion: string;
  country: string;
  countryCode: string;
};

export async function reverseGeocode(
  lat: number,
  lng: number,
  lang?: string,
): Promise<GeoAddress | null> {
  try {
    const { address } = await apiFetch<{ address: GeoAddress }>('/api/geo/reverse', {
      method: 'POST',
      body: { latitude: lat, longitude: lng, language: lang },
    });
    return address;
  } catch {
    return null;
  }
}

/**
 * Translate a reverse-geocoded (English) address into the target language
 * through the backend's text-translation chain. The code fields (postcode,
 * countryCode) are never translated. On any failure the source address is
 * returned unchanged, so a missing translation never blocks filling the form.
 */
export async function translateGeoAddress(addr: GeoAddress, locale: string): Promise<GeoAddress> {
  if (!locale || locale === 'en') return addr;
  try {
    const res = await apiFetch<{ texts: string[] }>('/api/translate/text', {
      method: 'POST',
      body: {
        texts: [addr.address, addr.city, addr.stateRegion, addr.country],
        from: 'en',
        to: locale,
      },
    });
    const [address, city, stateRegion, country] = res.texts;
    return {
      ...addr,
      address: address ?? addr.address,
      city: city ?? addr.city,
      stateRegion: stateRegion ?? addr.stateRegion,
      country: country ?? addr.country,
    };
  } catch {
    return addr;
  }
}
