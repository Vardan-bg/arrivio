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
    const res = await fetch(url, { headers: { 'User-Agent': 'Arrivio/1.0' } });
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
