import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { reverseGeocode } from '@/lib/geocode';
import type { GeoAddress } from '@/lib/geocode';
import { mapStart, type MapCenter } from '@/lib/map-start';

type Props = {
  onLocationSelect: (lat: number, lng: number, address: GeoAddress) => void;
  latitude?: number | null;
  longitude?: number | null;
  /** Center used when no pin exists (e.g., the user's confirmed region). */
  defaultCenter?: MapCenter | null;
};

/**
 * Native map picker. Uses Apple Maps (MapKit) on iOS and Google Maps on Android
 * via react-native-maps. Tap to drop a pin (or drag it), then "Use this
 * location" reverse-geocodes it. Web uses `location-picker.web.tsx` (MapLibre).
 */
export function LocationPicker({
  onLocationSelect,
  latitude,
  longitude,
  defaultCenter,
}: Props) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<{ lat: number; lng: number } | null>(null);
  const [applying, setApplying] = useState(false);

  const pin =
    pending ?? (latitude != null && longitude != null ? { lat: latitude, lng: longitude } : null);
  const start = mapStart(pin?.lat, pin?.lng, defaultCenter);

  async function handleApply() {
    if (!pending) return;
    setApplying(true);
    const a = await reverseGeocode(pending.lat, pending.lng, 'en');
    if (a) onLocationSelect(pending.lat, pending.lng, a);
    setPending(null);
    setApplying(false);
  }

  return (
    <ThemedView style={{ gap: Spacing.one, backgroundColor: 'transparent' }}>
      <ThemedText type="small">{t('locationPicker.mapHint')}</ThemedText>
      <MapView
        style={styles.map}
        initialRegion={{
          latitude: start.latitude,
          longitude: start.longitude,
          latitudeDelta: start.latitudeDelta,
          longitudeDelta: start.longitudeDelta,
        }}
        onPress={(event) =>
          setPending({
            lat: event.nativeEvent.coordinate.latitude,
            lng: event.nativeEvent.coordinate.longitude,
          })
        }
      >
        {pin && (
          <Marker
            coordinate={{ latitude: pin.lat, longitude: pin.lng }}
            draggable
            onDragEnd={(event) =>
              setPending({
                lat: event.nativeEvent.coordinate.latitude,
                lng: event.nativeEvent.coordinate.longitude,
              })
            }
          />
        )}
      </MapView>
      <Pressable
        style={[styles.btn, !pending && styles.btnDisabled]}
        onPress={handleApply}
        disabled={!pending || applying}
      >
        <ThemedText style={styles.btnText}>
          {applying ? t('common.loading') : t('locationPicker.apply')}
        </ThemedText>
      </Pressable>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  map: { width: '100%', height: 400, borderRadius: 8, overflow: 'hidden' },
  btn: { backgroundColor: '#333', padding: Spacing.two, borderRadius: 8, alignItems: 'center' },
  btnDisabled: { opacity: 0.4 },
  btnText: { color: '#fff', fontWeight: '600' },
});
