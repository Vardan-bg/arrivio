import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { reverseGeocode } from '@/lib/geocode';
import type { GeoAddress } from '@/lib/geocode';
import { mapStart, type MapCenter } from '@/lib/map-start';
import { mapsEnabled } from '@/lib/maps';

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
export function LocationPicker({ onLocationSelect, latitude, longitude, defaultCenter }: Props) {
  const { t } = useTranslation();
  const { height: windowHeight } = useWindowDimensions();
  // Leave room for the sheet's title and actions on shorter phones.
  const mapHeight = Math.max(220, Math.min(400, Math.round(windowHeight * 0.38)));
  const [pending, setPending] = useState<{ lat: number; lng: number } | null>(null);
  const [removedExisting, setRemovedExisting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [lookupFailed, setLookupFailed] = useState(false);
  const [center, setCenter] = useState<{ lat: number; lng: number } | null>(null);

  const existingPin =
    !removedExisting && latitude != null && longitude != null
      ? { lat: latitude, lng: longitude }
      : null;
  const pin = pending ?? existingPin;
  const start = mapStart(pin?.lat, pin?.lng, defaultCenter);

  async function handleApply() {
    if (!pending) return;
    setApplying(true);
    setLookupFailed(false);
    const a = await reverseGeocode(pending.lat, pending.lng, 'en');
    if (a) {
      onLocationSelect(pending.lat, pending.lng, a);
      setPending(null);
    } else setLookupFailed(true);
    setApplying(false);
  }

  if (!mapsEnabled()) {
    return (
      <ThemedView style={{ gap: Spacing.one, backgroundColor: 'transparent' }}>
        <ThemedText type="small">{t('locationPicker.unavailable')}</ThemedText>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={{ gap: Spacing.one, backgroundColor: 'transparent' }}>
      <ThemedText type="small">{t('locationPicker.mapHint')}</ThemedText>
      <View style={styles.mapWrap}>
        <MapView
          style={[styles.map, { height: mapHeight }]}
          initialRegion={{
            latitude: start.latitude,
            longitude: start.longitude,
            latitudeDelta: start.latitudeDelta,
            longitudeDelta: start.longitudeDelta,
          }}
          onRegionChangeComplete={(region) =>
            setCenter({ lat: region.latitude, lng: region.longitude })
          }
          onPress={(event) => {
            setRemovedExisting(false);
            setPending({
              lat: event.nativeEvent.coordinate.latitude,
              lng: event.nativeEvent.coordinate.longitude,
            });
          }}
        >
          {pin && (
            <Marker
              coordinate={{ latitude: pin.lat, longitude: pin.lng }}
              draggable
              onDragEnd={(event) => {
                setRemovedExisting(false);
                setPending({
                  lat: event.nativeEvent.coordinate.latitude,
                  lng: event.nativeEvent.coordinate.longitude,
                });
              }}
            />
          )}
        </MapView>
        <View pointerEvents="none" style={styles.centerTarget} />
      </View>
      {lookupFailed && (
        <ThemedText accessibilityRole="alert">{t('locationPicker.lookupFailed')}</ThemedText>
      )}
      <Button
        title={t('locationPicker.useCenter')}
        variant="secondary"
        onPress={() => {
          const point = center ?? { lat: start.latitude, lng: start.longitude };
          setRemovedExisting(false);
          setPending(point);
        }}
      />
      <Button
        title={t('locationPicker.apply')}
        variant="secondary"
        onPress={handleApply}
        disabled={!pending}
        loading={applying}
      />
      {pending && (
        <Button
          title={t('locationPicker.removePin')}
          variant="ghost"
          onPress={() => {
            setPending(null);
            setRemovedExisting(true);
          }}
        />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  mapWrap: { width: '100%', position: 'relative' },
  map: { width: '100%', borderRadius: 8, overflow: 'hidden' },
  centerTarget: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 18,
    height: 18,
    marginLeft: -9,
    marginTop: -9,
    borderRadius: 9,
    borderWidth: 3,
    borderColor: '#2563eb',
    backgroundColor: 'rgba(37,99,235,0.18)',
  },
});
