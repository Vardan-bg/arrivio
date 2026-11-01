export type MapCenter = { latitude: number; longitude: number };

export type MapStart = MapCenter & {
  zoom: number;
  latitudeDelta: number;
  longitudeDelta: number;
};

/**
 * Initial viewport for the location picker.
 *
 * A saved pin wins. Without one, the user's confirmed region (defaultCenter)
 * keeps a new queue/org out of the old [0, 20] Sahara placeholder, which made
 * the map look broken until the user panned across the world. If neither is
 * available, show a wide world view; the picker still works by clicking.
 */
export function mapStart(
  latitude?: number | null,
  longitude?: number | null,
  defaultCenter?: MapCenter | null,
): MapStart {
  if (latitude != null && longitude != null) {
    return {
      latitude,
      longitude,
      zoom: 14,
      latitudeDelta: 0.05,
      longitudeDelta: 0.05,
    };
  }
  if (defaultCenter) {
    return {
      latitude: defaultCenter.latitude,
      longitude: defaultCenter.longitude,
      zoom: 11,
      latitudeDelta: 0.3,
      longitudeDelta: 0.3,
    };
  }
  return {
    latitude: 20,
    longitude: 0,
    zoom: 1.5,
    latitudeDelta: 90,
    longitudeDelta: 90,
  };
}
