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
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&addressdetails=1${lang ? `&accept-language=${lang}` : ''}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'attnd.io/1.0' } });
    if (!res.ok) return null;
    const data = await res.json();
    const addr = data.address ?? {};
    return {
      address: [addr.road, addr.house_number].filter(Boolean).join(' ') || addr.display_name || '',
      city: addr.city || addr.town || addr.village || addr.municipality || '',
      postcode: addr.postcode || '',
      stateRegion: addr.state || addr.region || addr.county || '',
      country: addr.country || '',
      countryCode: addr.country_code?.toUpperCase?.() || '',
    };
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
