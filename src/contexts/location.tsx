import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import * as Location from 'expo-location';
import { Platform } from 'react-native';

import { storage } from '@/lib/storage';
import { useAuth } from '@/contexts/auth';
import { getAccountRegion, setAccountRegion } from '@/lib/api/account';
import { COUNTRIES } from '@/lib/constants/countries';
import { selectedRegion } from '@/lib/location-region';
import { reverseGeocode } from '@/lib/geocode';
import { detectIpRegion } from '@/lib/ip-region';

export type UserLocation = {
  country: string;
  countryCode?: string | null;
  city: string;
  latitude: number | null;
  longitude: number | null;
  source: 'gps' | 'manual' | 'ip' | 'default';
  detectedAt?: number;
  confirmed?: boolean;
};

const DEFAULT_LOCATION: UserLocation = {
  country: '',
  city: '',
  latitude: null,
  longitude: null,
  source: 'default',
};

const STORAGE_KEY = '@attndio/manual_location';
// A failed or unavailable region lookup is retried after an hour, not on every
// reload, so a provider outage cannot turn into a request storm per visitor.
const IP_FAILURE_KEY = '@attndio/ip_region_failure';
const IP_FAILURE_TTL = 60 * 60 * 1000;

type LocationContextValue = {
  location: UserLocation;
  locating: boolean;
  setManualLocation: (
    country: string,
    city: string,
    countryCode?: string,
    latitude?: number,
    longitude?: number,
  ) => void;
  detectLocation: () => Promise<boolean>;
  locationError: 'insecure' | 'permission' | 'unavailable' | null;
  confirmRegion: () => void;
  regionConfirmed: boolean;
  syncRegion: () => Promise<void>;
};

const LocationContext = createContext<LocationContextValue | null>(null);

export function LocationProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const [location, setLocation] = useState<UserLocation>(DEFAULT_LOCATION);
  const [locating, setLocating] = useState(true);
  const [initializing, setInitializing] = useState(true);
  const [locationError, setLocationError] = useState<LocationContextValue['locationError']>(null);
  const currentUser = useRef(user?.id);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const lastSynced = useRef('');
  const pending = useRef<{
    key: string;
    countryCode: string | null;
    promise: Promise<void>;
  } | null>(null);
  const selectionRevision = useRef(0);
  useEffect(() => {
    currentUser.current = user?.id;
    lastSynced.current = '';
  }, [user?.id]);

  const detectLocation = useCallback(async () => {
    const revision = ++selectionRevision.current;
    setInitializing(false);
    setLocating(true);
    setLocationError(null);
    try {
      if (
        Platform.OS === 'web' &&
        typeof window !== 'undefined' &&
        window.isSecureContext === false
      ) {
        setLocationError('insecure');
        return false;
      }
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        if (revision === selectionRevision.current) setLocationError('permission');
        return false;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const { latitude, longitude } = pos.coords;
      let country = '';
      let countryCode = '';
      let city = '';
      try {
        const [place] = await Location.reverseGeocodeAsync({ latitude, longitude });
        countryCode = place?.isoCountryCode ?? '';
        if (place?.country) country = place.country;
        if (place?.city) city = place.city;
        else if (place?.region) city = place.region;
      } catch {}
      if (!countryCode) {
        const place = await reverseGeocode(latitude, longitude, 'en');
        countryCode = place?.countryCode ?? '';
        country = place?.country ?? country;
        city = place?.city || place?.stateRegion || city;
      }
      // A failed reverse lookup must never replace the selected region with a guess.
      const next: UserLocation = {
        country,
        countryCode,
        city,
        latitude: Math.round(latitude * 100) / 100,
        longitude: Math.round(longitude * 100) / 100,
        source: 'gps',
        confirmed: true,
      };
      if (revision === selectionRevision.current && selectedRegion(next)) {
        setLocation(next);
        void storage.set(STORAGE_KEY, JSON.stringify(next));
        return true;
      }
      if (revision === selectionRevision.current) setLocationError('unavailable');
    } catch {
      // Retain the last chosen region on permission, network or GPS failure.
      if (revision === selectionRevision.current) setLocationError('unavailable');
    } finally {
      if (revision === selectionRevision.current) setLocating(false);
    }
    return false;
  }, []);

  useEffect(() => {
    (async () => {
      let previousIp: UserLocation | null = null;
      try {
        const saved = await storage.get(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          const candidate: UserLocation = {
            ...parsed,
            source: ['manual', 'gps', 'ip'].includes(parsed.source) ? parsed.source : 'manual',
          };
          const age = Date.now() - (candidate.detectedAt ?? 0);
          const freshIp = candidate.source !== 'ip' || (age >= 0 && age < 6 * 3600000);
          if (candidate.source === 'ip') previousIp = candidate;
          if (
            typeof candidate.country === 'string' &&
            typeof candidate.city === 'string' &&
            selectedRegion({ ...candidate, confirmed: true }) &&
            freshIp
          ) {
            if (selectionRevision.current === 0) {
              setLocation({
                country: parsed.country,
                countryCode: parsed.countryCode,
                city: parsed.city,
                latitude: parsed.latitude ?? null,
                longitude: parsed.longitude ?? null,
                source: candidate.source,
                detectedAt: candidate.detectedAt,
                confirmed: candidate.source === 'ip' ? candidate.confirmed === true : true,
              });
              setLocating(false);
            }
            return;
          }
        }
      } catch {}
      // A passive IP suggestion must not hold the first-visit controls behind
      // an external network request. Saved choices have already been restored;
      // visitors can now use the map/GPS while this best-effort lookup runs.
      if (selectionRevision.current !== 0) return;
      setLocating(false);
      const lastFailure = Number(await storage.get(IP_FAILURE_KEY));
      if (selectionRevision.current !== 0) return;
      if (
        Number.isFinite(lastFailure) &&
        lastFailure > 0 &&
        Date.now() - lastFailure < IP_FAILURE_TTL
      ) {
        return;
      }
      const ipRegion = await detectIpRegion();
      if (selectionRevision.current !== 0) {
        return;
      }
      if (ipRegion) {
        void storage.remove(IP_FAILURE_KEY);
        const next = {
          ...ipRegion,
          confirmed:
            previousIp?.confirmed === true && previousIp.countryCode === ipRegion.countryCode,
        };
        setLocation(next);
        void storage.set(STORAGE_KEY, JSON.stringify(next));
        setLocating(false);
        return;
      }
      void storage.set(IP_FAILURE_KEY, String(Date.now()));
      // GPS is requested only by an explicit button in the first-visit prompt.
      setLocating(false);
    })().finally(() => setInitializing(false));
  }, [detectLocation]);

  const setManualLocation = useCallback(
    (
      country: string,
      city: string,
      countryCode?: string,
      latitude?: number,
      longitude?: number,
    ) => {
      selectionRevision.current += 1;
      setInitializing(false);
      setLocating(false);
      setLocationError(null);
      const loc: UserLocation = {
        country,
        countryCode,
        city,
        latitude: latitude ?? null,
        longitude: longitude ?? null,
        source: 'manual',
        confirmed: true,
      };
      setLocation(loc);
      void storage.set(STORAGE_KEY, JSON.stringify(loc));
    },
    [],
  );

  const confirmRegion = useCallback(() => {
    const next = { ...location, confirmed: true };
    if (!selectedRegion(next)) return;
    selectionRevision.current += 1;
    setInitializing(false);
    setLocationError(null);
    setLocation(next);
    void storage.set(STORAGE_KEY, JSON.stringify(next));
  }, [location]);

  const syncRegion = useCallback((): Promise<void> => {
    const userId = user?.id;
    if (!userId) return Promise.resolve();
    const selection = selectedRegion(location);
    const key = `${userId}:${JSON.stringify(selection)}`;
    if (pending.current?.key === key) return pending.current.promise;
    if (!pending.current && lastSynced.current === key) return Promise.resolve();
    const promise = queue.current
      .catch(() => {})
      .then(async () => {
        if (currentUser.current !== userId) return;
        if (selection) {
          await setAccountRegion(selection);
          if (currentUser.current !== userId) return;
        } else {
          const { region } = await getAccountRegion();
          if (currentUser.current !== userId) return;
          if (region.countryCode) {
            const country =
              COUNTRIES.find((entry) => entry.code === region.countryCode)?.name ??
              region.countryCode;
            setLocation((previous) =>
              previous.source === 'default'
                ? {
                    country,
                    countryCode: region.countryCode,
                    city: region.city ?? '',
                    latitude: null,
                    longitude: null,
                    source: region.source ?? 'manual',
                    confirmed: true,
                  }
                : previous,
            );
          }
        }
        lastSynced.current = key;
      });
    queue.current = promise;
    pending.current = { key, countryCode: selection?.countryCode ?? null, promise };
    const clearPending = () => {
      if (pending.current?.promise === promise) pending.current = null;
    };
    void promise.then(clearPending, clearPending);
    return promise;
  }, [location, user?.id]);

  useEffect(() => {
    if (!locating && !initializing) void syncRegion().catch(() => {});
  }, [locating, initializing, syncRegion]);

  return (
    <LocationContext.Provider
      value={{
        location,
        locating,
        setManualLocation,
        detectLocation,
        locationError,
        confirmRegion,
        regionConfirmed: selectedRegion(location) !== null,
        syncRegion,
      }}
    >
      {children}
    </LocationContext.Provider>
  );
}

export function useLocation() {
  const ctx = useContext(LocationContext);
  if (!ctx) throw new Error('useLocation must be used within LocationProvider');
  return ctx;
}

/** For screens that can render before/without the provider (unit tests). */
export function useOptionalLocation() {
  return useContext(LocationContext);
}
