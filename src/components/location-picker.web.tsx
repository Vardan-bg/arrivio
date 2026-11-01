import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { reverseGeocode } from '@/lib/geocode';
import type { GeoAddress } from '@/lib/geocode';
import { mapStart, type MapCenter } from '@/lib/map-start';

const MAP_STYLE =
  'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json';
const MAPLIBRE_CSS = 'https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.css';

function ensureMaplibreCss() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('maplibre-gl-css')) return;
  const link = document.createElement('link');
  link.id = 'maplibre-gl-css';
  link.rel = 'stylesheet';
  link.href = MAPLIBRE_CSS;
  document.head.appendChild(link);
}

type Props = {
  onLocationSelect: (lat: number, lng: number, address: GeoAddress) => void;
  latitude?: number | null;
  longitude?: number | null;
  /** Center used when no pin exists (e.g., the user's confirmed region). */
  defaultCenter?: MapCenter | null;
};

export function LocationPicker({
  onLocationSelect,
  latitude,
  longitude,
  defaultCenter,
}: Props) {
  const { t } = useTranslation();
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const selectRef = useRef(onLocationSelect);
  const [pending, setPending] = useState<{ lat: number; lng: number } | null>(null);
  const [applying, setApplying] = useState(false);
  const defaultLat = defaultCenter?.latitude ?? null;
  const defaultLng = defaultCenter?.longitude ?? null;
  const [locating, setLocating] = useState(
    latitude == null && longitude == null && defaultLat == null,
  );

  useEffect(() => {
    selectRef.current = onLocationSelect;
  }, [onLocationSelect]);

  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      ensureMaplibreCss();
      const maplibregl = (await import('maplibre-gl')).default;
      if (cancelled || !mapContainerRef.current || mapRef.current) return;

      const start = mapStart(
        latitude,
        longitude,
        defaultLat != null && defaultLng != null
          ? { latitude: defaultLat, longitude: defaultLng }
          : null,
      );
      const map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: MAP_STYLE,
        center: [start.longitude, start.latitude],
        zoom: start.zoom,
      });
      map.addControl(new maplibregl.NavigationControl(), 'top-right');
      map.addControl(
        new maplibregl.GeolocateControl({
          positionOptions: { enableHighAccuracy: true },
          trackUserLocation: false,
        }),
        'top-right',
      );

      map.on('click', (e: { lngLat: { lng: number; lat: number } }) => {
        const { lng, lat } = e.lngLat;
        if (markerRef.current) {
          markerRef.current.setLngLat([lng, lat]);
        } else {
          markerRef.current = new maplibregl.Marker({ draggable: true })
            .setLngLat([lng, lat])
            .addTo(map);
          const el = markerRef.current.getElement();
          if (el) el.style.pointerEvents = 'none';
        }
        setPending({ lat, lng });
      });

      map.on('load', () => {
        if (latitude != null && longitude != null) {
          markerRef.current = new maplibregl.Marker({ draggable: true })
            .setLngLat([longitude, latitude])
            .addTo(map);
          const marker = markerRef.current;
          marker.on('dragend', () => {
            const position = marker.getLngLat();
            setPending({ lat: position.lat, lng: position.lng });
          });
          setLocating(false);
          return;
        }
        setLocating(true);
        const done = () => setLocating(false);
        if (!('permissions' in navigator)) {
          done();
          return;
        }
        const timeout = setTimeout(done, 10000);
        navigator.permissions
          .query({ name: 'geolocation' as PermissionName })
          .then((status) => {
            if (status.state === 'granted') {
              navigator.geolocation.getCurrentPosition(
                (pos) => {
                  map.jumpTo({
                    center: [pos.coords.longitude, pos.coords.latitude],
                    zoom: 14,
                  });
                  clearTimeout(timeout);
                  done();
                },
                () => {
                  clearTimeout(timeout);
                  done();
                },
                { enableHighAccuracy: true, timeout: 8000 },
              );
            } else {
              clearTimeout(timeout);
              done();
            }
          })
          .catch(() => {
            clearTimeout(timeout);
            done();
          });
      });

      mapRef.current = map;
    }

    initMap();
    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
      }
    };
  }, [latitude, longitude, defaultLat, defaultLng]);

  async function handleApply() {
    if (!pending) return;
    setApplying(true);
    const a = await reverseGeocode(pending.lat, pending.lng, 'en');
    if (a) selectRef.current(pending.lat, pending.lng, a);
    setPending(null);
    setApplying(false);
  }

  return (
      <ThemedView style={{ gap: Spacing.one, backgroundColor: 'transparent' }}>
      <ThemedText type="small">{t('locationPicker.mapHint')}</ThemedText>
      <div
        ref={mapContainerRef}
        style={{ width: '100%', height: 400, borderRadius: 8, overflow: 'hidden', position: 'relative' }}
      >
        {locating && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              backgroundColor: 'rgba(128,128,128,0.6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 2,
            }}
          >
            <ThemedText>{t('locationPicker.centering')}</ThemedText>
          </div>
        )}
      </div>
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
  btn: { backgroundColor: '#333', padding: Spacing.two, borderRadius: 8, alignItems: 'center' },
  btnDisabled: { opacity: 0.4 },
  btnText: { color: '#fff', fontWeight: '600' },
});
